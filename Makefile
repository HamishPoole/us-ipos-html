.PHONY: dev frontend test check
dev:
	npm run dev
frontend:
	npm run build
test: frontend
	npm test
check: test

IBKR_ROOT ?= ..
.PHONY: refresh
refresh:
	"$(IBKR_ROOT)/venv/bin/python" scripts/refresh.py --ibkr-root "$(IBKR_ROOT)"
	npm run build
