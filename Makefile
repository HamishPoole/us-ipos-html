.PHONY: dev frontend test check
dev:
	npm run dev
frontend:
	npm run build
test: frontend
	python3 -m unittest discover -s tests
	npm test
check: test

IBKR_ROOT ?= ..
.PHONY: refresh
refresh:
	"$(IBKR_ROOT)/venv/bin/python" scripts/refresh.py --ibkr-root "$(IBKR_ROOT)"
	npm run build

.PHONY: sources
sources:
	"$(IBKR_ROOT)/venv/bin/python" scripts/public_series.py
	"$(IBKR_ROOT)/venv/bin/python" scripts/prospectuses.py --ibkr-root "$(IBKR_ROOT)"
