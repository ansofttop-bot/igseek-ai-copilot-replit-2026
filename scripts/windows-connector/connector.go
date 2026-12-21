// Package main implements the disk-only Windows receiver's message protocol.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const endpoint = "/api/device-connector"
const limit = 32768

var tokenFormat = regexp.MustCompile("^[A-Za-z0-9_-]{43}$")
var idFormat = regexp.MustCompile("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
var unverified = errors.New("No current, matching disk-space task. Nothing was run.")

func originOf(value string) (string, error) {
	u, err := url.Parse(value)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Path != "" && u.Path != "/") ||
		u.RawPath != "" || strings.ContainsAny(value, "?#\\") ||
		(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) {
		return "", errors.New("Use your HTTPS IGseek origin without credentials or a path. HTTP is allowed only on numeric test loopback.")
	}
	for _, r := range value {
		if r < 33 || r > 126 {
			return "", errors.New("Invalid connector origin.")
		}
	}
	return u.Scheme + "://" + u.Host, nil
}

type api struct {
	target string
	token  string
	client *http.Client
}
type statusError int

func (s statusError) Error() string { return fmt.Sprintf("IGseek request failed (HTTP %d).", s) }

func newAPI(origin, token string) (*api, error) {
	target, err := originOf(origin)
	if err != nil {
		return nil, err
	}
	if !tokenFormat.MatchString(token) {
		return nil, errors.New("Invalid terminal receiving token.")
	}
	return &api{target + endpoint, token, &http.Client{
		Timeout: 8 * time.Second,
		Transport: &http.Transport{
			DialContext:         (&net.Dialer{Timeout: 5 * time.Second}).DialContext,
			TLSHandshakeTimeout: 5 * time.Second,
		}, // No ambient proxy.
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

func (a *api) call(ctx context.Context, data map[string]any, out any) error {
	body, err := json.Marshal(data)
	if err != nil {
		return errors.New("Invalid connector request.")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.target, bytes.NewReader(body))
	if err != nil {
		return errors.New("Invalid connector request.")
	}
	req.Header.Set("X-IGseek-Device-Token", a.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Cache-Control", "no-store")
	resp, err := a.client.Do(req)
	if err != nil {
		return errors.New("Could not reach this IGseek origin.")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return statusError(resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || len(raw) > limit {
		return errors.New("Invalid IGseek response.")
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return errors.New("Invalid IGseek response.")
	}
	return nil
}

type task struct {
	ID      string    `json:"id"`
	Kind    string    `json:"kind"`
	Status  string    `json:"status"`
	Expires time.Time `json:"expiresAt"`
}

func (a *api) paired(ctx context.Context) error {
	var session struct {
		State, Platform string
		Capabilities    []string
	}
	if err := a.call(ctx, map[string]any{"action": "pair_status"}, &session); err != nil {
		return err
	}
	if session.State != "paired" || session.Platform != "windows" || len(session.Capabilities) != 1 || session.Capabilities[0] != "disk_space" {
		return errors.New("Use a confirmed Windows disk-space pairing token.")
	}
	return nil
}

func (a *api) next(ctx context.Context) (*task, error) {
	var values map[string]json.RawMessage
	if err := a.call(ctx, map[string]any{"action": "task_next"}, &values); err != nil {
		return nil, err
	}
	value, ok := values["task"]
	if !ok {
		return nil, errors.New("Invalid IGseek task response.")
	}
	if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
		return nil, nil
	}
	var t task
	decoder := json.NewDecoder(bytes.NewReader(value))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&t); err != nil || !idFormat.MatchString(t.ID) || t.Kind != "disk_space" ||
		(t.Status != "queued" && t.Status != "awaiting_confirmation") || t.Expires.IsZero() {
		return nil, errors.New("Unexpected task. No local action was run.")
	}
	return &t, nil
}

func (a *api) progress(ctx context.Context, t *task, state, output string) error {
	send := map[string]any{"action": "task_progress", "taskId": t.ID, "status": state}
	if state == "completed" {
		send["detail"] = "terminal_exit"
		send["result"] = map[string]string{"output": output}
	}
	return a.call(ctx, send, nil)
}

func offered(t *task) bool { return t != nil && time.Now().Before(t.Expires) }

func perform(ctx context.Context, a *api, t *task, ask func(string) string, say func(string), disk func() (string, error)) error {
	if !offered(t) {
		return unverified
	}
	if err := a.progress(ctx, t, "awaiting_confirmation", ""); err != nil {
		return err
	}
	say("Proposed action: read available and total bytes for the Windows system volume. No file or command will run.")
	if ask("Type run to check it once; Enter to decline (status only): ") != "run" {
		return a.progress(ctx, t, "cancelled", "")
	}
	fresh, err := a.next(ctx)
	if err != nil {
		return err
	}
	if !offered(fresh) || t.ID != fresh.ID || t.Kind != fresh.Kind || !t.Expires.Equal(fresh.Expires) {
		return unverified
	}
	if err = a.progress(ctx, t, "awaiting_confirmation", ""); err != nil {
		return err
	}
	if !offered(t) || ctx.Err() != nil {
		return unverified
	}
	output, err := disk()
	if err != nil {
		say("Windows did not return disk statistics.")
		if ask("Type send to report failure (no output); Enter to decline: ") == "send" {
			return a.progress(ctx, t, "error", "")
		}
		return a.progress(ctx, t, "cancelled", "")
	}
	say("Local preview:")
	say(output)
	if ask("Type send to share these exact numbers with your paired IGseek account; Enter to decline: ") != "send" {
		return a.progress(ctx, t, "cancelled", "")
	}
	for offered(t) && ctx.Err() == nil {
		err = a.progress(ctx, t, "completed", output)
		if err == nil {
			say("Status sent to IGseek.")
			return nil
		}
		var code statusError
		if errors.As(err, &code) && code >= 400 && code < 500 && code != 429 {
			break
		}
		say("The report could not be sent. Retrying will not rerun the disk check.")
		if ask("Type retry to send the same report; Enter to stop: ") != "retry" {
			break
		}
	}
	if err != nil {
		return err
	}
	return unverified
}

func receive(ctx context.Context, a *api, ask func(string) string, say func(string), disk func() (string, error)) error {
	if err := a.paired(ctx); err != nil {
		return err
	}
	say("Paired and waiting for disk space tasks. Keep this window open; Ctrl+C stops it.")
	handled := map[string]bool{}
	for ctx.Err() == nil {
		t, err := a.next(ctx)
		if err == nil && offered(t) && !handled[t.ID] {
			handled[t.ID] = true
			err = perform(ctx, a, t, ask, say, disk)
		}
		if err != nil {
			var code statusError
			if errors.As(err, &code) && (code == 401 || code == 403) {
				return errors.New("The terminal token is not authorized. Pair again.")
			}
			say(err.Error())
		}
		if len(handled) >= 1000 {
			return errors.New("Session limit reached. Restart the companion to continue.")
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(3 * time.Second):
		}
	}
	return nil
}
