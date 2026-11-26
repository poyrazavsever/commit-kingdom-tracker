package ai_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wakatime/wakatime-cli/pkg/ai"
)

func writeUsageFile(t *testing.T, path string, lines ...string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestCollectUsage_SumsEachToolPerDayAndModelWithoutDoubleCounting(t *testing.T) {
	home := t.TempDir()
	t.Setenv("CLAUDE_CONFIG_DIR", "")
	t.Setenv("CODEX_HOME", "")

	// Claude: the same streamed message twice counts once (its last copy); an old message is outside the window.
	writeUsageFile(t, filepath.Join(home, ".claude", "projects", "p", "s.jsonl"),
		`{"timestamp":"2026-11-27T09:00:00Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-5-5","usage":{"input_tokens":5,"output_tokens":10,"cache_read_input_tokens":100,"cache_creation_input_tokens":20}}}`,
		`{"timestamp":"2026-11-27T09:00:01Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-5-5","usage":{"input_tokens":5,"output_tokens":40,"cache_read_input_tokens":100,"cache_creation_input_tokens":20}}}`,
		`{"timestamp":"2026-11-27T09:05:00Z","requestId":"r2","message":{"id":"m2","model":"claude-opus-5-5","usage":{"input_tokens":1,"output_tokens":2,"cache_read_input_tokens":300,"cache_creation_input_tokens":0}}}`,
		`{"timestamp":"2026-11-20T09:00:00Z","requestId":"r0","message":{"id":"m0","model":"claude-opus-5-5","usage":{"input_tokens":999,"output_tokens":999}}}`,
		`{"timestamp":"2026-11-27T09:06:00Z","type":"user","message":{"role":"user","content":"never read"}}`,
	)

	// A resumed session copies m2 into a new file: still once.
	writeUsageFile(t, filepath.Join(home, ".claude", "projects", "p", "resumed.jsonl"),
		`{"timestamp":"2026-11-27T09:05:00Z","requestId":"r2","message":{"id":"m2","model":"claude-opus-5-5","usage":{"input_tokens":1,"output_tokens":2,"cache_read_input_tokens":300,"cache_creation_input_tokens":0}}}`,
	)

	// Codex: running totals become deltas under the latest turn's model; input includes cached and cache-write parts.
	writeUsageFile(t, filepath.Join(home, ".codex", "sessions", "2026", "11", "27", "rollout.jsonl"),
		`{"timestamp":"2026-11-27T10:00:00Z","type":"turn_context","payload":{"model":"gpt-5.5-codex"}}`,
		`{"timestamp":"2026-11-27T10:00:05Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1000,"cached_input_tokens":600,"cache_write_input_tokens":100,"output_tokens":50}}}}`,
		`{"timestamp":"2026-11-27T10:01:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1500,"cached_input_tokens":1000,"cache_write_input_tokens":100,"output_tokens":80}}}}`,
		`{"timestamp":"2026-11-27T10:01:01Z","type":"event_msg","payload":{"type":"token_count","info":null}}`,
	)

	// Gemini: a chat file; thoughts count as output, input minus cached plus tool as fresh input.
	writeUsageFile(t, filepath.Join(home, ".gemini", "tmp", "proj", "chats", "session-1.json"),
		`{"sessionId":"s","messages":[{"id":"g1","type":"gemini","timestamp":"2026-11-27T11:00:00Z","model":"gemini-3-pro","tokens":{"input":500,"output":30,"cached":200,"thoughts":20,"tool":10,"total":560}},{"id":"u1","type":"user","timestamp":"2026-11-27T10:59:00Z","content":"never read"}]}`,
	)

	from := time.Date(2026, 11, 25, 0, 0, 0, 0, time.UTC)
	days := ai.CollectUsage(home, from, time.UTC)

	byTool := map[string]ai.UsageDay{}
	for _, d := range days {
		byTool[d.Tool] = d
	}

	if len(days) != 3 {
		t.Fatalf("want one row per tool, got %d: %+v", len(days), days)
	}

	claude := byTool[ai.UsageToolClaude]
	if claude.Date != "2026-11-27" || claude.Model != "claude-opus-5-5" || claude.InputTokens != 6 || claude.OutputTokens != 42 ||
		claude.CacheReadTokens != 400 || claude.CacheWriteTokens != 20 || claude.Requests != 2 {
		t.Fatalf("claude: %+v", claude)
	}

	codex := byTool[ai.UsageToolCodex]
	if codex.Model != "gpt-5.5-codex" || codex.InputTokens != 400 || codex.CacheReadTokens != 1000 || codex.CacheWriteTokens != 100 ||
		codex.OutputTokens != 80 || codex.Requests != 2 {
		t.Fatalf("codex: %+v", codex)
	}

	gemini := byTool[ai.UsageToolGemini]
	if gemini.Model != "gemini-3-pro" || gemini.InputTokens != 310 || gemini.OutputTokens != 50 || gemini.CacheReadTokens != 200 || gemini.Requests != 1 {
		t.Fatalf("gemini: %+v", gemini)
	}
}

func TestCollectUsage_NothingToReadIsEmpty(t *testing.T) {
	t.Setenv("CLAUDE_CONFIG_DIR", "")
	t.Setenv("CODEX_HOME", "")

	if days := ai.CollectUsage(t.TempDir(), time.Now().AddDate(0, 0, -3), time.UTC); len(days) != 0 {
		t.Fatalf("want nothing, got %+v", days)
	}
}
