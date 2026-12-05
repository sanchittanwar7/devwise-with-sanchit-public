# Local chat demo

A small, dependency-free Node.js example: browser → local Node backend → local Ollama chat API → selected local model. The backend requests a complete response; conversation history stays in the browser's memory. It supports text chat with either listed model. Use the Ollama app for the vision image demonstration. A separate [Whisper transcription demo](transcription/README.md) includes a sample video and setup instructions.

## Run

1. Install [Ollama](https://ollama.com/download), open it, and make sure the service is running. Pull the models if you haven't already:

   ```sh
   ollama pull qwen3:8b
   ollama pull qwen2.5vl:7b
   ollama list
   ```

2. From this `demo` folder, start the backend with Node 18 or later:

   ```sh
   node server.mjs
   ```

3. Open [http://localhost:3000](http://localhost:3000). Select a model and send a message. The first response can take time while the model loads. Switching models or choosing New chat clears the in-browser conversation. Stop the backend with Ctrl+C.

The server listens only on your computer. It does not require an API key or install dependencies. It only allows the two named local models; it doesn't support image upload. If a model is missing, Ollama returns an error; pull the appropriate tag. If the connection fails, open or start Ollama. If port 3000 is occupied, launch with `PORT=3001 node server.mjs` and open that port instead. This is a teaching proof of concept, not a production server.

## Show the request

The browser posts the selected model and conversation to this demo's `/api/chat`. In `server.mjs`, the backend forwards them to `http://127.0.0.1:11434/api/chat` with `stream: false`, then returns the model's text to the browser. Change the model options and allowlist together if you want to try another local model.

## Transcribe a video locally

See [the transcription demo](transcription/README.md) for Python setup and a sample video. It runs separately from Ollama and includes an option to save word timestamps.
