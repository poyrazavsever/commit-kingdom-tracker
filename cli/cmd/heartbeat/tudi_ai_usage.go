package heartbeat

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"

	cmdapi "github.com/wakatime/wakatime-cli/cmd/api"
	"github.com/wakatime/wakatime-cli/pkg/ai"
	"github.com/wakatime/wakatime-cli/pkg/api"
	"github.com/wakatime/wakatime-cli/pkg/ini"
	"github.com/wakatime/wakatime-cli/pkg/log"
	"github.com/wakatime/wakatime-cli/pkg/params"
)

// tudi-tracker (Etap 8.6): after the AI activity sync, at most every usageEvery, the last usageDays local days of AI
// token totals go to the server, which replaces what it had for them. Failing here never fails the activity sync.
const (
	usageEvery     = 15 * time.Minute
	usageDays      = 3
	usageStampFile = ".tudi-ai-usage"
)

func syncAIUsage(ctx context.Context, apiParams params.API) {
	logger := log.Extract(ctx)

	home, _, err := ini.WakaHomeDir(ctx)
	if err != nil {
		return
	}

	stamp := filepath.Join(home, usageStampFile)
	if data, err := os.ReadFile(stamp); err == nil { // #nosec G304 -- our own stamp file.
		if last, err := time.Parse(time.RFC3339, strings.TrimSpace(string(data))); err == nil && time.Since(last) < usageEvery {
			return
		}
	}

	userHome, err := os.UserHomeDir()
	if err != nil {
		return
	}

	now := time.Now()
	from := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.Local).AddDate(0, 0, -(usageDays - 1))

	collected := ai.CollectUsage(userHome, from, time.Local)
	if len(collected) == 0 {
		_ = os.WriteFile(stamp, []byte(now.UTC().Format(time.RFC3339)), 0o600)

		return
	}

	days := make([]api.AIUsageDay, len(collected))
	for i, d := range collected {
		days[i] = api.AIUsageDay(d)
	}

	client, err := cmdapi.NewClient(ctx, apiParams)
	if err != nil {
		logger.Warnf("ai usage: no api client: %s", err)

		return
	}

	if err := client.SendAIUsage(ctx, days); err != nil {
		logger.Warnf("ai usage not sent: %s", err)

		return
	}

	_ = os.WriteFile(stamp, []byte(now.UTC().Format(time.RFC3339)), 0o600)
	logger.Debugf("sent ai usage for %d day/tool/model rows", len(days))
}
