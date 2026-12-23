package sandbox

import (
	"context"
	"cyberstrike-ai/internal/config"
	"cyberstrike-ai/internal/evidence"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestSandboxArgumentsAndCleanup(t *testing.T) {
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{Enabled: true}}).Sandbox
	m := New(t.TempDir(), func() config.SandboxConfig { return cfg })
	var calls [][]string
	m.run = func(_ context.Context, args ...string) ([]byte, error) {
		calls = append(calls, args)
		return []byte("id"), nil
	}
	root, e := m.Workspace("owner", "conversation")
	if e != nil {
		t.Fatal(e)
	}
	i, e := m.Ensure(context.Background(), "scope", root)
	if e != nil {
		t.Fatal(e)
	}
	argv := strings.Join(calls[0], " ")
	for _, flag := range []string{"--cap-drop ALL", "--security-opt no-new-privileges", "--read-only", "--network none", "--pids-limit 128"} {
		if !strings.Contains(argv, flag) {
			t.Fatal(argv)
		}
	}
	if strings.Contains(argv, "docker.sock") {
		t.Fatal(argv)
	}
	m.Ensure(context.Background(), "scope", root)
	if len(calls) != 1 {
		t.Fatal("recreated running container")
	}
	if e = m.Stop("scope"); e != nil || len(m.List()) != 0 || calls[1][2] != i.Name {
		t.Fatal(e, calls)
	}
}

func TestSingleCommandCancelPreservesSessionContainer(t *testing.T) {
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{Enabled: true}}).Sandbox
	m := New(t.TempDir(), func() config.SandboxConfig { return cfg })
	var calls [][]string
	m.run = func(_ context.Context, args ...string) ([]byte, error) {
		calls = append(calls, args)
		return []byte("id"), nil
	}
	root, err := m.Workspace("owner", "conv-1")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Ensure(context.Background(), "scope-1", root); err != nil {
		t.Fatal(err)
	}
	if err := m.terminateExec("csai-task-test", "tok-123"); err != nil {
		t.Fatal(err)
	}
	if len(m.List()) != 1 {
		t.Fatalf("expected container to remain active after command cancel, got %d", len(m.List()))
	}
	last := strings.Join(calls[len(calls)-1], " ")
	if strings.Contains(last, "rm --force") || !strings.Contains(last, "exec csai-task-test") {
		t.Fatalf("unexpected cancel command: %s", last)
	}
}
func TestConfineRejectsEscape(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	os.WriteFile(filepath.Join(outside, "secret"), []byte("private"), 0600)
	os.Symlink(outside, filepath.Join(root, "escape"))
	for _, path := range []string{"../secret", filepath.Join(root, "escape", "secret")} {
		if _, e := Confine(root, path, true); e == nil {
			t.Fatal("escape accepted")
		}
	}
}

// A container deployment mounts the daemon-visible path but must keep the
// in-container path as the mount target and working directory, otherwise exec
// commands would look in a directory that does not exist inside the container.
func TestHostWorkspaceRootMapsBindSourceOnly(t *testing.T) {
	base := t.TempDir()
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{
		Enabled:           true,
		HostWorkspaceRoot: "/run/desktop/mnt/host/d/csai-data/workspace",
	}}).Sandbox
	m := New(base, func() config.SandboxConfig { return cfg })
	var calls [][]string
	m.run = func(_ context.Context, args ...string) ([]byte, error) {
		calls = append(calls, args)
		return []byte("id"), nil
	}
	root, e := m.Workspace("owner", "conversation")
	if e != nil {
		t.Fatal(e)
	}
	if _, e = m.Ensure(context.Background(), "scope", root); e != nil {
		t.Fatal(e)
	}
	argv := strings.Join(calls[0], " ")
	want := "type=bind,source=/run/desktop/mnt/host/d/csai-data/workspace/conversations/conversation,target=" + root
	if !strings.Contains(argv, want) {
		t.Fatalf("bind mount is not mapped for the daemon:\n%s\nwant: %s", argv, want)
	}
	if !strings.Contains(argv, "--workdir "+root) {
		t.Fatalf("workdir must stay the in-container path: %s", argv)
	}
}

// Without a mapping the previous behaviour is preserved: source equals target.
func TestBindSourceDefaultsToSamePath(t *testing.T) {
	base := t.TempDir()
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{Enabled: true}}).Sandbox
	m := New(base, func() config.SandboxConfig { return cfg })
	root, e := m.Workspace("owner", "conversation")
	if e != nil {
		t.Fatal(e)
	}
	source, e := m.bindSource(cfg, root)
	if e != nil {
		t.Fatal(e)
	}
	if source != root {
		t.Fatalf("bind source = %q, want %q", source, root)
	}
}

// A mapping must never let a workspace outside the configured root escape to an
// unrelated daemon path.
func TestBindSourceRejectsOutsideRoot(t *testing.T) {
	base := t.TempDir()
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{
		Enabled:           true,
		HostWorkspaceRoot: "/host/workspace",
	}}).Sandbox
	m := New(base, func() config.SandboxConfig { return cfg })
	if _, e := m.bindSource(cfg, t.TempDir()); e == nil {
		t.Fatal("path outside the sandbox root must be rejected")
	}
}

// A relative host root cannot identify a daemon path.
func TestBindSourceRejectsRelativeRoot(t *testing.T) {
	base := t.TempDir()
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{
		Enabled:           true,
		HostWorkspaceRoot: "relative/workspace",
	}}).Sandbox
	m := New(base, func() config.SandboxConfig { return cfg })
	root, e := m.Workspace("owner", "conversation")
	if e != nil {
		t.Fatal(e)
	}
	if _, e = m.bindSource(cfg, root); e == nil {
		t.Fatal("relative host workspace root must be rejected")
	}
}

// The status endpoint must name the failure so the UI can show a remedy instead
// of a bare "unavailable".
func TestStatusReportsDockerFailureReason(t *testing.T) {
	cfg := evidence.Normalize(config.OperationsConfig{Sandbox: config.SandboxConfig{Enabled: true}}).Sandbox
	m := New(t.TempDir(), func() config.SandboxConfig { return cfg })
	m.run = func(_ context.Context, args ...string) ([]byte, error) {
		return []byte("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"),
			errors.New("exit status 1")
	}
	status := m.Status(context.Background())
	if status["available"] != false {
		t.Fatalf("available = %v", status["available"])
	}
	if status["reason"] != "daemon_unreachable" {
		t.Fatalf("reason = %v", status["reason"])
	}
}

func TestDockerFailureReasonClassifiesSocketAndCLI(t *testing.T) {
	for _, tc := range []struct {
		err    error
		output string
		want   string
	}{
		{exec.ErrNotFound, "", "cli_not_installed"},
		{errors.New("exit status 1"), "dial unix /var/run/docker.sock: connect: no such file or directory", "socket_not_mounted"},
		{errors.New("exit status 1"), "permission denied while trying to connect", "socket_permission_denied"},
		{errors.New("some other failure"), "", "unknown"},
	} {
		if got := dockerFailureReason(tc.err, []byte(tc.output)); got != tc.want {
			t.Errorf("dockerFailureReason(%v, %q) = %q, want %q", tc.err, tc.output, got, tc.want)
		}
	}
}
