package ai

import (
	"time"

	"github.com/wakatime/wakatime-cli/pkg/heartbeat"
)

// tudiActivityEvery is how often Claude's work without a file change (commands, searches, answers) becomes a
// heartbeat (tudi-tracker). Upstream reports only prompts and file reads and edits, so planning, research and testing
// with Claude left gaps that ended the session. 0 turns it off, for the upstream tests.
var tudiActivityEvery = time.Minute

// tudiNotTyped tells text the person did not type from a prompt: a prompt marks them at the keyboard.
func tudiNotTyped(line claudeLogLine) bool {
	return line.IsMeta || line.IsCompactSummary || (line.Origin != nil && line.Origin.Kind != "" && line.Origin.Kind != "human")
}

// tudiActivity returns a heartbeat for a log line that shows Claude at work, at most one every tudiActivityEvery. It
// carries no prompt flag, so the server counts it only while the person is around (ADR-038).
func (g Claude) tudiActivity(
	line claudeLogLine,
	sent Heartbeats,
	sessionEntity, sessionID, version, model, complexity, cwd string,
	ideSession bool,
) *heartbeat.Heartbeat {
	if tudiActivityEvery <= 0 || line.Message == nil || line.Type == nil || tudiNotTyped(line) {
		return nil
	}

	if *line.Type != "assistant" && *line.Type != "user" {
		return nil
	}

	at := heartbeatTimestamp(line.Timestamp)
	if len(sent) > 0 && at-sent[len(sent)-1].Time < tudiActivityEvery.Seconds() {
		return nil
	}

	h := g.newHeartbeat(
		nil,
		sessionID,
		nil,
		sessionEntity,
		heartbeat.AppType,
		heartbeat.PointerTo(false),
		cwd,
		at,
		g.userAgent(sessionEntity, version, model, complexity, ideSession),
	)

	return &h
}

// SetTudiActivityForTests changes how often activity becomes a heartbeat, for tests in other packages; 0 turns it off.
func SetTudiActivityForTests(every time.Duration) {
	tudiActivityEvery = every
}
