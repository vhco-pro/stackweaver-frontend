// Copyright (c) 2026 VH & Co BV. Licensed under the Business Source License 1.1. See LICENSE for details.

/**
 * The agent runbook the prompt points at. It lives in frontend/public/agent-setup/, so the public
 * site serves it as Markdown, and it routes the agent to the install, first-workspace and provider
 * runbooks beside it. Those restate the public guides and link to them; the guides stay the
 * source of truth.
 */
export const AGENT_SETUP_URL = 'https://stackweaver.sh/agent-setup/start.md';

/** What the hero's agent pill copies: one line a person pastes into a coding agent. */
export const AGENT_PROMPT = `Fetch ${AGENT_SETUP_URL} and follow it to set me up with Stackweaver. Ask me before you change anything.`;
