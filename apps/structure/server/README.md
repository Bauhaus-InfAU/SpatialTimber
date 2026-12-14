# Server of Structure Check

The structure service: `service.py` (HTTP on 127.0.0.1:8775), `engine.py` (the model, loaded once, and its job queue), `check.py` (the page's question: a building as drawn, with the model's suggestions), `test_service.py` (tests against a running service).

How to start it, what it needs and how to test it: [../README.md](../README.md). The routes: [../INTERFACE.md](../INTERFACE.md). The model: [../MODEL_CARD.md](../MODEL_CARD.md).
