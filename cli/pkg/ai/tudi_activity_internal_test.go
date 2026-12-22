package ai

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func tudiParse(t *testing.T, lines ...string) Heartbeats {
	t.Helper()

	tudiActivityEvery = time.Minute

	t.Cleanup(func() { tudiActivityEvery = 0 })

	path := filepath.Join(t.TempDir(), "session.jsonl")
	require.NoError(t, os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600))

	got, err := Claude{After: time.Date(2026, 12, 22, 8, 0, 0, 0, time.UTC)}.parseTranscript(t.Context(), path)
	require.NoError(t, err)

	return got
}

func tudiLine(at, kind, extra, content string) string {
	return `{"timestamp":"2026-12-22T` + at + `Z","sessionId":"s","version":"2.1.45","cwd":"/tmp","type":"` + kind + `"` + extra +
		`,"message":{"role":"` + kind + `","content":` + content + `}}`
}

// A session of commands and answers, with no file touched, keeps sending heartbeats; only the typed text is a prompt.
func TestTudiActivity_WorkWithoutFileChanges(t *testing.T) {
	got := tudiParse(t,
		tudiLine("09:00:00", "user", "", `"why is the build slow?"`),
		tudiLine("09:00:20", "assistant", "", `[{"type":"text","text":"looking"}]`),
		tudiLine("09:02:00", "assistant", "", `[{"type":"tool_use","name":"Bash"}]`),
		tudiLine("09:02:30", "user", "", `[{"type":"tool_result","content":"ok"}]`),
		tudiLine("09:04:00", "assistant", "", `[{"type":"text","text":"done"}]`),
	)

	require.Len(t, got, 3)
	assert.Positive(t, got[0].AIPromptLength)
	assert.Zero(t, got[1].AIPromptLength)
	assert.Zero(t, got[2].AIPromptLength)
	assert.InDelta(t, 240, got[2].Time-got[0].Time, 0.001)
}

// What Claude Code writes into the log itself does not put the person at the keyboard.
func TestTudiActivity_NoticesAreNotPrompts(t *testing.T) {
	got := tudiParse(t,
		tudiLine("09:00:00", "user", `,"isMeta":true`, `"[notice]"`),
		tudiLine("09:05:00", "user", `,"isCompactSummary":true`, `"This session is being continued"`),
		tudiLine("09:10:00", "user", `,"origin":{"kind":"task-notification"}`, `"a task finished"`),
		tudiLine("09:15:00", "user", `,"origin":{"kind":"human"}`, `"thanks"`),
	)

	require.Len(t, got, 1)
	assert.Positive(t, got[0].AIPromptLength)
}
