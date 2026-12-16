SHELL := /bin/bash
.DEFAULT_GOAL := help

DEMO_PORT     ?= 8080
K8S_PORT      ?= 8081
KIND_CLUSTER  ?= chatapp-demo
NAMESPACE     ?= default
ENV_FILE      ?= .env
KUBE_CONTEXT  ?=
REGISTRY      ?=
CONFIRM       ?=
export DEMO_PORT KIND_CLUSTER NAMESPACE ENV_FILE KUBE_CONTEXT REGISTRY CONFIRM

# Work around a Docker credential helper that is configured but not installed.
DOCKER_CONFIG_OVERRIDE := $(shell scripts/docker-config.sh)
ifneq ($(DOCKER_CONFIG_OVERRIDE),)
export DOCKER_HOST ?= $(shell docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null)
export DOCKER_CONFIG := $(DOCKER_CONFIG_OVERRIDE)
endif

# --env-file /dev/null: Compose must not pick up a real .env.
COMPOSE := docker compose --env-file /dev/null -f demo/compose.yaml
KUBECTL := kubectl $(if $(KUBE_CONTEXT),--context $(KUBE_CONTEXT)) --namespace $(NAMESPACE)
KIND_KUBECTL := kubectl --context kind-$(KIND_CLUSTER) --namespace $(NAMESPACE)

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "} /^##@/ {printf "\n%s\n", substr($$0, 5)} /^[a-z0-9-]+:.*## / {printf "  make %-18s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

##@ Local demo (needs Docker only)
.PHONY: demo demo-check demo-logs demo-status demo-down
demo: ## Build and start the whole app, create demo accounts, send a test message
	$(COMPOSE) up --build --detach --wait --wait-timeout 300
	@$(MAKE) --no-print-directory demo-check
	@echo "Open http://localhost:$(DEMO_PORT)   (stop with: make demo-down)"

demo-check: ## Re-run the end-to-end check against the running demo
	@$(COMPOSE) exec -T backend node /usr/src/app/demo/check.mjs http://frontend --seed

demo-logs: ## Follow the demo's app logs
	$(COMPOSE) logs --follow backend frontend

demo-status: ## Show the demo's containers
	$(COMPOSE) ps

demo-down: ## Stop the demo and delete its data
	$(COMPOSE) down --volumes --remove-orphans

##@ Kubernetes
.PHONY: k8s-demo k8s-demo-open k8s-demo-down deploy deploy-status restart undeploy
k8s-demo: ## Deploy to a local kind cluster with generated secrets (needs kind, kubectl)
	@scripts/k8s-deploy.sh demo
	@echo "Run: make k8s-demo-open   (remove with: make k8s-demo-down)"

k8s-demo-open: ## Serve the kind deployment on http://localhost:8081 until Ctrl+C
	$(KIND_KUBECTL) port-forward service/frontend-service $(K8S_PORT):80

k8s-demo-down: ## Delete the kind cluster and its data
	kind delete cluster --name $(KIND_CLUSTER)

deploy: ## Deploy to the current context using ENV_FILE (options: KUBE_CONTEXT REGISTRY NAMESPACE)
	@scripts/k8s-deploy.sh deploy

deploy-status: ## Show deployments, pods and services
	$(KUBECTL) get deployments,pods,services

restart: ## Restart the app pods, e.g. after changing a secret
	$(KUBECTL) rollout restart deployment/backend-deployment deployment/frontend-deployment

undeploy: ## Remove the app and its services; keeps the database volume and secret
	@read -r -p "Remove chatapp from context '$(or $(KUBE_CONTEXT),$(shell kubectl config current-context 2>/dev/null))', namespace '$(NAMESPACE)'? [y/N] " answer; \
	  [[ "$$answer" =~ ^[Yy]$$ ]] || { echo cancelled; exit 1; }
	$(KUBECTL) delete --ignore-not-found $(foreach f,$(filter-out k8s/secret.yaml k8s/postgres-pvc.yaml,$(wildcard k8s/*.yaml)),-f $(f))

##@ Development
.PHONY: install check test-integration
install: ## Install dependencies from the lockfile
	npm ci

check: ## Unit tests and type check
	npm test
	npm run typecheck

test-integration: ## Integration tests against throwaway containers
	npm run test:integration -w backend
