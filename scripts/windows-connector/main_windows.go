// Windows x64 foreground console client. No subprocesses, services, or local persistence.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")
var getMode = kernel.NewProc("GetConsoleMode")
var setMode = kernel.NewProc("SetConsoleMode")
var sysDirectory = kernel.NewProc("GetWindowsDirectoryW")
var volumePath = kernel.NewProc("GetVolumePathNameW")
var diskFree = kernel.NewProc("GetDiskFreeSpaceExW")

func consoleMode(f *os.File) (uint32, bool) {
	var mode uint32
	ok, _, _ := getMode.Call(f.Fd(), uintptr(unsafe.Pointer(&mode)))
	return mode, ok != 0
}

type answer struct {
	text string
	err  error
}

func readLine(ctx context.Context, console *bufio.Reader) (string, error) {
	ch := make(chan answer, 1)
	go func() {
		line, err := console.ReadString('\n')
		if len(line) > 1024 {
			ch <- answer{"", errors.New("Input too long.")}
		} else {
			ch <- answer{strings.TrimSpace(line), err}
		}
	}()
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case result := <-ch:
		return result.text, result.err
	}
}

func secret(ctx context.Context, console *bufio.Reader) (string, error) {
	mode, ok := consoleMode(os.Stdin)
	if !ok {
		return "", errors.New("An interactive Windows console is required for hidden input.")
	}
	okSet, _, _ := setMode.Call(os.Stdin.Fd(), uintptr(mode&^0x0004)) // ENABLE_ECHO_INPUT
	if okSet == 0 {
		return "", errors.New("Could not disable console echo. No token was read.")
	}
	defer setMode.Call(os.Stdin.Fd(), uintptr(mode))
	fmt.Print("Terminal receiving token (hidden): ")
	defer fmt.Println()
	return readLine(ctx, console)
}

func diskSpace() (string, error) {
	// Never accepts a drive or path from a task. Find the volume holding Windows
	// via Win32, then read its capacity without listing files or mapped drives.
	system := make([]uint16, 32768)
	n, _, _ := sysDirectory.Call(uintptr(unsafe.Pointer(&system[0])), uintptr(len(system)))
	if n == 0 || n >= uintptr(len(system)) {
		return "", errors.New("Could not determine Windows volume.")
	}
	path := make([]uint16, 32768)
	ok, _, _ := volumePath.Call(uintptr(unsafe.Pointer(&system[0])), uintptr(unsafe.Pointer(&path[0])), uintptr(len(path)))
	if ok == 0 {
		return "", errors.New("Could not determine Windows volume.")
	}
	var available, total uint64
	ok, _, _ = diskFree.Call(uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&available)), uintptr(unsafe.Pointer(&total)), 0)
	if ok == 0 || available > total {
		return "", errors.New("Could not read Windows volume capacity.")
	}
	return fmt.Sprintf("Windows system volume\nAvailable: %d bytes (%.2f GiB)\nTotal: %d bytes (%.2f GiB)", available, float64(available)/(1<<30), total, float64(total)/(1<<30)), nil
}

func run() error {
	flag.Usage = func() {
		fmt.Fprintln(os.Stderr, "IGseek Connector for Windows x64: read-only system disk space.")
		fmt.Fprintln(os.Stderr, "Usage: IGseek-Connector-Windows-x64.exe --origin https://YOUR-IGSEEK-HOST")
	}
	host := flag.String("origin", "", "Your paired IGseek origin")
	flag.Parse()
	origin, err := originOf(*host)
	if err != nil {
		flag.Usage()
		return err
	}
	if flag.NArg() != 0 {
		return errors.New("Unexpected arguments.")
	}
	if _, ok := consoleMode(os.Stdout); !ok {
		return errors.New("Open an interactive Windows console (PowerShell or Command Prompt).")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	console := bufio.NewReader(os.Stdin)
	fmt.Println("Connector:", origin+endpoint)
	fmt.Println("Use the temporary token from a Windows disk-space pairing at this origin. It stays in memory.")
	received, err := secret(ctx, console)
	if err != nil {
		return err
	}
	connector, err := newAPI(origin, received)
	received = ""
	if err != nil {
		return err
	}
	ask := func(prompt string) string {
		fmt.Print(prompt)
		value, err := readLine(ctx, console)
		if errors.Is(err, io.EOF) {
			stop()
		}
		return value
	}
	return receive(ctx, connector, ask, func(value string) { fmt.Println(value) }, diskSpace)
}

func main() {
	if err := run(); err != nil && !errors.Is(err, context.Canceled) {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
