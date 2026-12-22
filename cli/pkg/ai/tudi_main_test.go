package ai

import (
	"os"
	"testing"
)

// TestMain runs the upstream AI parsing tests without Tudi's one-day lookback (tudi-tracker): their log fixtures are
// dated, and the lookback would hide them. TestTudiCutoff turns the limit back on for itself. Claude's activity
// heartbeats are off too: upstream counts exact heartbeats; tudi_activity_internal_test.go turns them on.
func TestMain(m *testing.M) {
	tudiLookback = 0
	tudiActivityEvery = 0

	os.Exit(m.Run())
}
