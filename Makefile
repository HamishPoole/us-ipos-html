.PHONY: dev frontend test check
dev:
	npm run dev
frontend:
	npm run build
test: frontend
	npm test
check: test
