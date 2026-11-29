---
order: 15
summary: Connect a provider and choose a model in four steps.
keywords: provider, key, model, setup
---
# Connect a model provider in four steps

Open [Settings → Setup → Add a model with an API key](loom:settings:setup) on the web, or run `loom providers:guide` in a project:

1. Choose a provider and add its key. Custom providers need a base URL; their API key is optional.
2. Test the saved key by fetching the provider's model list. If authentication fails, correct the credentials and retry. Custom servers without a model-list endpoint can continue with a model id.
3. Pick a model from the returned list, or choose Use another model id for a custom server. The default model alias points to it.
4. Choose a project and add a model agent. That agent becomes the project's default agent.

The key stays in the daemon's private provider store and is never returned in the guide response. Changing the key or destination invalidates the successful test. Existing provider settings and model controls still work.
