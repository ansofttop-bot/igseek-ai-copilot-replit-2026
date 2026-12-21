package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

const fixtureID = "00000000-0000-4000-8000-000000000001"

var fixtureToken = strings.Repeat("x", 43)

func offer() *task {
	return &task{fixtureID, "disk_space", "queued", time.Now().UTC().Add(4 * time.Minute).Truncate(time.Millisecond)}
}

func TestOriginAndNoRedirect(t *testing.T) {
	for _, raw := range []string{"http://test.invalid", "https://user@example.com", "https://example.com/abc", "https://example.com?", "https://example.com/#test"} {
		if _, err := originOf(raw); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
	hits := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path != endpoint || r.Header.Get("X-IGseek-Device-Token") != fixtureToken {
			t.Error("unexpected request target or token")
		}
		http.Redirect(w, r, "/other", 307)
	}))
	defer server.Close()
	a, err := newAPI(server.URL, fixtureToken)
	if err != nil {
		t.Fatal(err)
	}
	if err = a.paired(context.Background()); err != statusError(307) || hits != 1 {
		t.Fatalf("redirect: hits=%d error=%v", hits, err)
	}
}

func TestWindowsPairAndDiskFlowWithExplicitSend(t *testing.T) {
	for _, tc := range []struct {
		name, platform                   string
		approve, stale, cancelRun, retry bool
	}{
		{name: "accepted", platform: "windows", approve: true}, {name: "kept local", platform: "windows"},
		{name: "declined", platform: "windows", cancelRun: true}, {name: "stale", platform: "windows", stale: true},
		{name: "wrong platform", platform: "linux"}, {name: "report retry", platform: "windows", approve: true, retry: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tk := offer()
			var calls []map[string]any
			sent := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var data map[string]any
				if r.URL.Path != endpoint || r.Method != "POST" || r.Header.Get("X-IGseek-Device-Token") != fixtureToken ||
					json.NewDecoder(r.Body).Decode(&data) != nil {
					t.Error("wrong wire request")
					http.Error(w, "bad", 400)
					return
				}
				calls = append(calls, data)
				switch data["action"] {
				case "pair_status":
					fmt.Fprintf(w, "{\"state\":\"paired\",\"platform\":%q,\"capabilities\":[\"disk_space\"]}", tc.platform)
				case "task_next":
					if tc.stale {
						fmt.Fprint(w, "{\"task\":null}")
					} else {
						_ = json.NewEncoder(w).Encode(map[string]any{"task": tk})
					}
				case "task_progress":
					if data["status"] == "completed" {
						sent++
						if tc.retry && sent == 1 {
							http.Error(w, "temporary", 503)
							return
						}
					}
					fmt.Fprint(w, "{}")
				default:
					t.Error("unexpected API action")
					http.Error(w, "bad action", 400)
				}
			}))
			defer server.Close()
			a, _ := newAPI(server.URL, fixtureToken)
			ctx := context.Background()
			if err := a.paired(ctx); tc.platform != "windows" {
				if err == nil {
					t.Fatal("Linux token accepted")
				}
				return
			} else if err != nil {
				t.Fatal(err)
			}
			reads := 0
			err := perform(ctx, a, tk, func(msg string) string {
				switch {
				case strings.HasPrefix(msg, "Type run") && !tc.cancelRun:
					return "run"
				case strings.HasPrefix(msg, "Type send") && tc.approve:
					return "send"
				case strings.HasPrefix(msg, "Type retry") && tc.retry:
					return "retry"
				default:
					return ""
				}
			}, func(string) {}, func() (string, error) {
				reads++
				if len(calls) != 4 || calls[2]["action"] != "task_next" || calls[3]["status"] != "awaiting_confirmation" {
					t.Error("did not verify live offer first")
				}
				return "Available: 100 bytes\nTotal: 200 bytes", nil
			})
			if tc.stale {
				if !errors.Is(err, unverified) || reads != 0 || sent != 0 {
					t.Fatalf("stale: %v, %d, %d", err, reads, sent)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if tc.cancelRun && reads != 0 {
				t.Fatal("decline ran disk query")
			}
			if !tc.cancelRun && reads != 1 {
				t.Fatalf("%d disk reads", reads)
			}
			if !tc.approve && sent != 0 {
				t.Fatal("shared without local approval")
			}
			if tc.approve {
				want := 1
				if tc.retry {
					want = 2
				}
				if sent != want {
					t.Fatalf("%d reports; want %d", sent, want)
				}
				last := calls[len(calls)-1]
				if last["detail"] != "terminal_exit" || !reflect.DeepEqual(last["result"], map[string]any{"output": "Available: 100 bytes\nTotal: 200 bytes"}) {
					t.Fatal(last)
				}
			}
		})
	}
}

func TestUnexpectedTaskParametersAreRejected(t *testing.T) {
	for _, extra := range []string{"\"path\":\"D:\",", "\"command\":\"unsupported\","} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprintf(w, "{\"task\":{%s\"kind\":\"disk_space\",\"id\":\"%s\",\"status\":\"queued\",\"expiresAt\":\"2035-01-01T10:00:00Z\"}}", extra, fixtureID)
		}))
		a, _ := newAPI(server.URL, fixtureToken)
		if _, err := a.next(context.Background()); err == nil {
			t.Fatal("accepted additional task parameters")
		}
		server.Close()
	}
}
