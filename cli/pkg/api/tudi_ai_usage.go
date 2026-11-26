package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// AIUsageDay is one day's AI tokens for one tool and model (tudi-tracker, Etap 8.6). Only numbers and the model name.
type AIUsageDay struct {
	Date             string `json:"date"`
	Tool             string `json:"tool"`
	Model            string `json:"model"`
	InputTokens      int64  `json:"input_tokens"`
	OutputTokens     int64  `json:"output_tokens"`
	CacheReadTokens  int64  `json:"cache_read_tokens"`
	CacheWriteTokens int64  `json:"cache_write_tokens"`
	Requests         int64  `json:"requests"`
}

// SendAIUsage replaces this computer's AI token totals for the given days on the server.
func (c *Client) SendAIUsage(ctx context.Context, days []AIUsageDay) error {
	data, err := json.Marshal(struct {
		Days []AIUsageDay `json:"days"`
	}{Days: days})
	if err != nil {
		return fmt.Errorf("failed to json encode ai usage: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/users/current/ai-usage", bytes.NewBuffer(data))
	if err != nil {
		return fmt.Errorf("failed to create ai usage request: %w", err)
	}

	req.Header.Set("Content-Type", "application/json")

	resp, err := c.Do(ctx, req)
	if err != nil {
		return fmt.Errorf("failed to send ai usage: %w", err)
	}
	defer resp.Body.Close()

	_, _ = io.Copy(io.Discard, resp.Body)

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("ai usage refused with status %d", resp.StatusCode)
	}

	return nil
}
