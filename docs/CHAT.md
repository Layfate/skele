# Chat (optional)

Open the panel with the **Chat** button in the top right, or Ctrl/⌘ J. Nothing is sent anywhere
until you connect an assistant and send a message.

| Assistant | What you need | Works in |
|---|---|---|
| **Claude** | [Claude Code](https://claude.com/claude-code) installed and signed in, or an API key | Desktop (both), browser (API key) |
| **Codex** | [Codex CLI](https://developers.openai.com/codex/cli) signed in with ChatGPT | Desktop |
| **OpenRouter** | An API key | Desktop and browser |
| **Ollama** | [Ollama](https://ollama.com) running, with at least one model | Desktop and browser |
| **Grok** | An xAI API key | Desktop and browser |

Connect several and switch between them, even in the middle of a chat.

- **Sharing pages:** the page you have open is attached to a new chat. Remove it with ×, or add
  others with +. The assistant sees only those pages, and can't change anything.
- **Replies** can be copied or saved as a page. They keep going if you close the panel.
- **Ollama in a browser:** Ollama accepts pages from `localhost` and `127.0.0.1`. For Skele hosted
  elsewhere, add its address to `OLLAMA_ORIGINS`.

## Privacy

- Messages go straight from your device to the assistant you picked.
- Chats and API keys are stored in the local app registry. Backups and exports never include
  them, and deleting a workspace deletes its chats.
- Claude Code and Codex are started without tools, MCP servers, shell or file access, in an empty
  folder of their own, and don't save the conversation.

The code is in `src/features/chat/` and `src-tauri/src/chat.rs`.
