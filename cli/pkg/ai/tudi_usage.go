package ai

import (
	"bufio"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Commit Kingdom AI spend (tudi-tracker, Etap 8.6): the token counts that Claude Code, Codex CLI and Gemini CLI write
// to their own local logs, summed per local day, tool and model. Only numbers and the model name leave the
// computer: never a prompt, an answer, code, a file name or a session id. The totals are recomputed from the logs
// every time, so sending a day twice replaces it instead of counting it twice.

// UsageDay is one day's tokens for one AI tool and model on this computer.
type UsageDay struct {
	Date             string `json:"date"`
	Tool             string `json:"tool"`
	Model            string `json:"model"`
	InputTokens      int64  `json:"input_tokens"`
	OutputTokens     int64  `json:"output_tokens"`
	CacheReadTokens  int64  `json:"cache_read_tokens"`
	CacheWriteTokens int64  `json:"cache_write_tokens"`
	Requests         int64  `json:"requests"`
}

// Usage tools, as the server knows them.
const (
	UsageToolClaude = "claude-code"
	UsageToolCodex  = "codex"
	UsageToolGemini = "gemini-cli"
)

type usageKey struct{ date, tool, model string }

type usageTotals struct {
	input, output, cacheRead, cacheWrite, requests int64
}

type usageCollector struct {
	from   time.Time
	loc    *time.Location
	totals map[usageKey]*usageTotals
}

func (c *usageCollector) add(at time.Time, tool, model string, input, output, cacheRead, cacheWrite int64) {
	if at.IsZero() || at.Before(c.from) {
		return
	}

	model = normalizeUsageModel(model)
	if input <= 0 && output <= 0 && cacheRead <= 0 && cacheWrite <= 0 {
		return
	}

	key := usageKey{date: at.In(c.loc).Format("2006-01-02"), tool: tool, model: model}

	t := c.totals[key]
	if t == nil {
		t = &usageTotals{}
		c.totals[key] = t
	}

	t.input += max(input, 0)
	t.output += max(output, 0)
	t.cacheRead += max(cacheRead, 0)
	t.cacheWrite += max(cacheWrite, 0)
	t.requests++
}

// CollectUsage reads the three tools' logs under home (and their own *_HOME overrides) and returns the totals for
// every local day from `from` on, sorted by day, tool and model. A missing or unreadable log is skipped.
func CollectUsage(home string, from time.Time, loc *time.Location) []UsageDay {
	if loc == nil {
		loc = time.Local
	}

	c := &usageCollector{from: from, loc: loc, totals: map[usageKey]*usageTotals{}}

	claudeDir := filepath.Join(home, ".claude")
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		claudeDir = dir
	}

	collectClaudeUsage(c, filepath.Join(claudeDir, "projects"))

	codexDir := filepath.Join(home, ".codex")
	if dir := os.Getenv("CODEX_HOME"); dir != "" {
		codexDir = dir
	}

	collectCodexUsage(c, filepath.Join(codexDir, "sessions"))
	collectCodexUsage(c, filepath.Join(codexDir, "archived_sessions"))
	collectGeminiUsage(c, filepath.Join(home, ".gemini", "tmp"))

	days := make([]UsageDay, 0, len(c.totals))
	for key, t := range c.totals {
		days = append(days, UsageDay{
			Date: key.date, Tool: key.tool, Model: key.model,
			InputTokens: t.input, OutputTokens: t.output, CacheReadTokens: t.cacheRead, CacheWriteTokens: t.cacheWrite, Requests: t.requests,
		})
	}

	sort.Slice(days, func(i, j int) bool {
		if days[i].Date != days[j].Date {
			return days[i].Date < days[j].Date
		}

		if days[i].Tool != days[j].Tool {
			return days[i].Tool < days[j].Tool
		}

		return days[i].Model < days[j].Model
	})

	return days
}

// normalizeUsageModel keeps a model id the price table can match: lower case, no spaces, at most 80 characters.
func normalizeUsageModel(model string) string {
	model = strings.ToLower(strings.Join(strings.Fields(model), "-"))
	if model == "" || model == "<synthetic>" {
		return "unknown"
	}

	if len(model) > 80 {
		model = model[:80]
	}

	return model
}

// recentFiles walks dir and calls visit for every file with one of the extensions changed since from.
func recentFiles(dir string, from time.Time, extensions []string, visit func(path string)) {
	_ = filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return nil
		}

		ext := filepath.Ext(entry.Name())
		matches := false

		for _, wanted := range extensions {
			if ext == wanted {
				matches = true
			}
		}

		if !matches {
			return nil
		}

		info, err := entry.Info()
		if err != nil || info.ModTime().Before(from) {
			return nil
		}

		visit(path)

		return nil
	})
}

func eachLine(path string, visit func(line []byte)) {
	file, err := os.Open(path) // #nosec G304 -- a log file found under the AI tool's own folder.
	if err != nil {
		return
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 0, 1024*1024), 64*1024*1024)

	for scanner.Scan() {
		visit(scanner.Bytes())
	}
}

// Claude Code: every assistant message carries message.usage; a streamed message is written several times under the
// same message id and request id, and a resumed session copies earlier messages into its new file, so each message
// counts once across all files, by its last copy.
func collectClaudeUsage(c *usageCollector, dir string) {
	type claudeUsageLine struct {
		Timestamp time.Time `json:"timestamp"`
		RequestID string    `json:"requestId"`
		Message   *struct {
			ID    string `json:"id"`
			Model string `json:"model"`
			Usage *struct {
				InputTokens              int64 `json:"input_tokens"`
				OutputTokens             int64 `json:"output_tokens"`
				CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
				CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
			} `json:"usage"`
		} `json:"message"`
	}

	type entry struct {
		at    time.Time
		model string
		in    int64
		out   int64
		read  int64
		write int64
	}

	seen := map[string]entry{}
	order := []string{}

	recentFiles(dir, c.from, []string{".jsonl"}, func(path string) {
		eachLine(path, func(line []byte) {
			if !strings.Contains(string(line), `"usage"`) {
				return
			}

			var row claudeUsageLine
			if json.Unmarshal(line, &row) != nil || row.Message == nil || row.Message.Usage == nil {
				return
			}

			u := row.Message.Usage
			id := row.Message.ID + "|" + row.RequestID

			if row.Message.ID == "" {
				id = row.Timestamp.String() + "|" + row.RequestID
			}

			if _, ok := seen[id]; !ok {
				order = append(order, id)
			}

			seen[id] = entry{at: row.Timestamp, model: row.Message.Model, in: u.InputTokens, out: u.OutputTokens, read: u.CacheReadInputTokens, write: u.CacheCreationInputTokens}
		})
	})

	for _, id := range order {
		e := seen[id]
		c.add(e.at, UsageToolClaude, e.model, e.in, e.out, e.read, e.write)
	}
}

// Codex CLI: token_count events carry the session's running total; each event adds what grew since the previous one,
// under the model of the latest turn_context. input_tokens includes the cached and written-to-cache parts.
func collectCodexUsage(c *usageCollector, dir string) {
	type codexUsage struct {
		InputTokens           int64 `json:"input_tokens"`
		CachedInputTokens     int64 `json:"cached_input_tokens"`
		CacheWriteInputTokens int64 `json:"cache_write_input_tokens"`
		OutputTokens          int64 `json:"output_tokens"`
	}

	type codexUsageLine struct {
		Timestamp time.Time `json:"timestamp"`
		Type      string    `json:"type"`
		Payload   *struct {
			Type  string `json:"type"`
			Model string `json:"model"`
			Info  *struct {
				TotalTokenUsage *codexUsage `json:"total_token_usage"`
			} `json:"info"`
		} `json:"payload"`
	}

	recentFiles(dir, c.from, []string{".jsonl"}, func(path string) {
		model := ""
		previous := codexUsage{}

		eachLine(path, func(line []byte) {
			text := string(line)
			if !strings.Contains(text, "turn_context") && !strings.Contains(text, "token_count") {
				return
			}

			var row codexUsageLine
			if json.Unmarshal(line, &row) != nil || row.Payload == nil {
				return
			}

			if row.Type == "turn_context" {
				model = firstNonEmptyString(row.Payload.Model, model)

				return
			}

			if row.Payload.Type != "token_count" || row.Payload.Info == nil || row.Payload.Info.TotalTokenUsage == nil {
				return
			}

			total := *row.Payload.Info.TotalTokenUsage

			delta := codexUsage{
				InputTokens:           total.InputTokens - previous.InputTokens,
				CachedInputTokens:     total.CachedInputTokens - previous.CachedInputTokens,
				CacheWriteInputTokens: total.CacheWriteInputTokens - previous.CacheWriteInputTokens,
				OutputTokens:          total.OutputTokens - previous.OutputTokens,
			}

			if delta.InputTokens < 0 || delta.OutputTokens < 0 {
				// The running total started over (a resumed or forked session): this event is all new.
				delta = total
			}

			previous = total
			fresh := delta.InputTokens - delta.CachedInputTokens - delta.CacheWriteInputTokens
			c.add(row.Timestamp, UsageToolCodex, model, fresh, delta.OutputTokens, delta.CachedInputTokens, delta.CacheWriteInputTokens)
		})
	})
}

// Gemini CLI: chat sessions under tmp/<project>/chats keep each model message with its tokens; a message saved again
// (JSON rewrite or JSONL update) counts once, by id. input includes the cached part; thoughts are billed as output.
func collectGeminiUsage(c *usageCollector, dir string) {
	type geminiUsageMessage struct {
		ID        string              `json:"id"`
		Timestamp string              `json:"timestamp"`
		Model     string              `json:"model"`
		Tokens    *geminiMessageToken `json:"tokens"`
	}

	recentFiles(dir, c.from, []string{".json", ".jsonl"}, func(path string) {
		if !strings.Contains(filepath.ToSlash(path), "/chats/") {
			return
		}

		seen := map[string]geminiUsageMessage{}
		order := []string{}
		keep := func(m geminiUsageMessage) {
			if m.Tokens == nil || m.ID == "" {
				return
			}

			if _, ok := seen[m.ID]; !ok {
				order = append(order, m.ID)
			}

			seen[m.ID] = m
		}

		if filepath.Ext(path) == ".json" {
			data, err := os.ReadFile(path) // #nosec G304 -- a chat file under Gemini's own folder.
			if err != nil {
				return
			}

			var session struct {
				Messages []geminiUsageMessage `json:"messages"`
			}

			if json.Unmarshal(data, &session) == nil {
				for _, m := range session.Messages {
					keep(m)
				}
			}
		} else {
			eachLine(path, func(line []byte) {
				var m geminiUsageMessage
				if json.Unmarshal(line, &m) == nil && m.Tokens != nil {
					keep(m)

					return
				}

				var control struct {
					Set *struct {
						Messages []geminiUsageMessage `json:"messages"`
					} `json:"$set"`
				}

				if json.Unmarshal(line, &control) == nil && control.Set != nil {
					for _, m := range control.Set.Messages {
						keep(m)
					}
				}
			})
		}

		for _, id := range order {
			m := seen[id]

			at, err := time.Parse(time.RFC3339Nano, m.Timestamp)
			if err != nil {
				continue
			}

			t := m.Tokens
			c.add(at, UsageToolGemini, m.Model, t.Input-t.Cached+t.Tool, t.Output+t.Thoughts, t.Cached, 0)
		}
	})
}
