---
order: 5
summary: Connect the phone to Loom on your computer.
keywords: phone, pair, mobile, device
---
# Pair a phone

Keep Loom running on your computer, then run `loom pair`. Scan the pairing QR code with the Loom phone app and follow its connection instructions. Pairing links expire, so generate another if the first no longer works.

Your phone needs a route to the computer: use the configured private network or Loom Cloud connection. If pairing works but chats will not load, check that the computer is awake and the daemon is running.

[Open Settings → Devices](loom:settings:devices) to inspect paired devices and revoke a lost phone. `loom clients` lists them in the terminal.

On the phone, open a project and choose a chat to send a request or answer an approval. The computer runs the agents; leaving the phone app does not stop their work.
