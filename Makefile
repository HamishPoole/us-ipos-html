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
	"$(IBKR_ROOT)/venv/bin/python" scripts/lab_data.py "$(IBKR_ROOT)"
	"$(IBKR_ROOT)/venv/bin/python" scripts/lab_extra.py "$(IBKR_ROOT)"
	"$(IBKR_ROOT)/venv/bin/python" scripts/path_earnings.py --root "$(IBKR_ROOT)"
	npm run build

.PHONY: sources
sources:
	"$(IBKR_ROOT)/venv/bin/python" scripts/lab_sources.py "$(IBKR_ROOT)"
	"$(IBKR_ROOT)/venv/bin/python" scripts/share_frames.py "$(IBKR_ROOT)"
	"$(IBKR_ROOT)/venv/bin/python" scripts/ownership_sources.py "$(IBKR_ROOT)" --download
	"$(IBKR_ROOT)/venv/bin/python" scripts/public_series.py
	"$(IBKR_ROOT)/venv/bin/python" scripts/prospectuses.py --ibkr-root "$(IBKR_ROOT)"

.PHONY: analysts analyst-archive
ANALYST_LIMIT ?= 600
ANALYST_MARKET ?= all
analysts:
	"$(IBKR_ROOT)/venv/bin/python" scripts/analyst_refresh.py --market "$(ANALYST_MARKET)" --root "$(IBKR_ROOT)" --limit "$(ANALYST_LIMIT)"
analyst-archive:
	"$(IBKR_ROOT)/venv/bin/python" scripts/analyst_data.py --root "$(IBKR_ROOT)"

.PHONY: analyst-schedule analyst-status analyst-unschedule test-analysts
analyst-schedule:
	python3 scripts/analyst_schedule.py install --root "$(IBKR_ROOT)"
analyst-status:
	python3 scripts/analyst_schedule.py status --root "$(IBKR_ROOT)"
analyst-unschedule:
	python3 scripts/analyst_schedule.py remove --root "$(IBKR_ROOT)"
test-analysts:
	"$(IBKR_ROOT)/venv/bin/python" -m unittest discover -s tests -p analyst_ingestion.py

.PHONY: buybacks
buybacks:
	"$(IBKR_ROOT)/venv/bin/python" scripts/buybacks.py --root "$(IBKR_ROOT)"

.PHONY: screener screener-refresh
screener:
	"$(IBKR_ROOT)/venv/bin/python" scripts/screener.py --root "$(IBKR_ROOT)"
screener-refresh:
	"$(IBKR_ROOT)/venv/bin/python" scripts/screener.py --root "$(IBKR_ROOT)" --fetch

.PHONY: test-screener
test-screener:
	"$(IBKR_ROOT)/venv/bin/python" -m unittest discover -s tests -p screen_history.py
