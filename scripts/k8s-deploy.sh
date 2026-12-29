#!/usr/bin/env bash
# Builds the images and deploys them to one Kubernetes context. Use it through make:
#   make deploy     the current context, secrets from ENV_FILE, asks for confirmation
#   make k8s-demo   a local kind cluster with generated secrets and demo accounts
# Values from ENV_FILE are passed to kubectl and never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

MODE="${1:?usage: k8s-deploy.sh deploy|demo}"
NAMESPACE="${NAMESPACE:-default}"
ENV_FILE="${ENV_FILE:-.env}"
REGISTRY="${REGISTRY:-}"
KIND_CLUSTER="${KIND_CLUSTER:-chatapp-demo}"
TIMEOUT="${TIMEOUT:-300s}"
SECRET_KEYS=(DB_USER DB_PASSWORD DB_NAME JWT_SECRET)

die() { echo "error: $*" >&2; exit 1; }
step() { echo; echo "==> $*"; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed ($2)"; }

need docker https://docs.docker.com/engine/install/
need kubectl https://kubernetes.io/docs/tasks/tools/

case "$MODE" in
  demo)
    need kind https://kind.sigs.k8s.io/docs/user/quick-start/
    if ! kind get clusters 2>/dev/null | grep -qx "$KIND_CLUSTER"; then
      step "Creating kind cluster $KIND_CLUSTER"
      kind create cluster --name "$KIND_CLUSTER" --wait 120s
    fi
    CONTEXT="kind-$KIND_CLUSTER"
    ;;
  deploy)
    CONTEXT="${KUBE_CONTEXT:-$(kubectl config current-context 2>/dev/null || true)}"
    [ -n "$CONTEXT" ] || die "no Kubernetes context; set KUBE_CONTEXT or run 'kubectl config use-context'"
    ;;
  *) die "unknown mode $MODE" ;;
esac

k() { kubectl --context "$CONTEXT" --namespace "$NAMESPACE" "$@"; }

# Prints KEY=VALUE for one key. An existing .env may use the old name JWT_SECRET_KEY.
env_line() {
  local key=$1 line
  line=$(grep -E "^${key}=." "$ENV_FILE" | tail -n 1 || true)
  if [ -z "$line" ] && [ "$key" = JWT_SECRET ]; then
    line=$(grep -E '^JWT_SECRET_KEY=.' "$ENV_FILE" | tail -n 1 || true)
    line=${line/#JWT_SECRET_KEY=/JWT_SECRET=}
  fi
  printf '%s' "$line"
}

if [ "$MODE" = deploy ]; then
  [ -f "$ENV_FILE" ] || die "$ENV_FILE not found; create it from .env.example or set ENV_FILE"
  missing=()
  for key in "${SECRET_KEYS[@]}"; do
    [ -n "$(env_line "$key")" ] || missing+=("$key")
  done
  [ ${#missing[@]} -eq 0 ] || die "$ENV_FILE is missing: ${missing[*]}"

  # Images must reach the cluster's nodes: local clusters share or load them, others pull.
  if [ -z "$REGISTRY" ]; then
    case "$CONTEXT" in
      kind-* | minikube | docker-desktop | rancher-desktop | orbstack) ;;
      *) die "context $CONTEXT is not a known local cluster; set REGISTRY=<registry/prefix> to push images" ;;
    esac
  fi

  echo "Deploy to context '$CONTEXT', namespace '$NAMESPACE'${REGISTRY:+, images via $REGISTRY}"
  if [ "${CONFIRM:-}" != yes ]; then
    [ -t 0 ] || die "not a terminal; pass CONFIRM=yes to deploy without a prompt"
    read -r -p "Continue? [y/N] " answer
    [[ "$answer" =~ ^[Yy]$ ]] || die "cancelled"
  fi
fi

# Tagged by image id instead of :latest, so a new build always rolls the pods.
publish_image() {
  local name=$1 dockerfile=$2 id image
  docker build --tag "$name:latest" --file "$dockerfile" . >&2
  id=$(docker image inspect --format '{{.Id}}' "$name:latest")
  id=${id#sha256:}
  image="${REGISTRY:+${REGISTRY%/}/}$name:${id:0:12}"
  docker tag "$name:latest" "$image"
  if [ -n "$REGISTRY" ]; then
    docker push "$image" >&2
  elif [[ "$CONTEXT" == kind-* ]]; then
    kind load docker-image "$image" --name "${CONTEXT#kind-}" >&2
  elif [ "$CONTEXT" = minikube ]; then
    minikube image load "$image" >&2
  fi
  echo "$image"
}

step "Building images"
BACKEND_IMAGE=$(publish_image backend-image app/backend/Dockerfile)
FRONTEND_IMAGE=$(publish_image frontend-image app/frontend/Dockerfile)

step "Applying configuration and secrets"
k get namespace "$NAMESPACE" >/dev/null 2>&1 || k create namespace "$NAMESPACE"
k apply -f k8s/configmap.yaml
apply_secret() {
  k create secret generic app-secrets --from-env-file=/dev/stdin --dry-run=client -o yaml | k apply -f -
}
if [ "$MODE" = deploy ]; then
  for key in "${SECRET_KEYS[@]}"; do echo "$(env_line "$key")"; done | apply_secret
elif ! k get secret app-secrets >/dev/null 2>&1; then
  # Generated once: Postgres keeps the password it was first started with.
  random() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
  printf 'DB_USER=demo\nDB_NAME=demo\nDB_PASSWORD=%s\nJWT_SECRET=%s\n' "$(random)" "$(random)" | apply_secret
fi

step "Starting Postgres, Kafka and Redis"
for file in postgres-pvc postgres-deployment postgres-service kafka-deployment kafka-service redis-deployment redis-service; do
  k apply -f "k8s/$file.yaml"
done
for name in postgres kafka redis; do
  k rollout status "deployment/$name-deployment" --timeout="$TIMEOUT"
done

step "Creating the Kafka topic"
for attempt in $(seq 1 20); do
  if k exec deployment/kafka-deployment -- /opt/bitnami/kafka/bin/kafka-topics.sh \
    --bootstrap-server localhost:9092 --create --if-not-exists --topic chat.message.create --partitions 3; then
    break
  fi
  [ "$attempt" -lt 20 ] || die "Kafka did not accept the topic"
  sleep 5
done

step "Rolling out the app"
sed "s|image: backend-image:latest|image: $BACKEND_IMAGE|" k8s/backend-deployment.yaml | k apply -f -
k apply -f k8s/backend-service.yaml
k rollout status deployment/backend-deployment --timeout="$TIMEOUT"
sed "s|image: frontend-image:latest|image: $FRONTEND_IMAGE|" k8s/frontend-deployment.yaml | k apply -f -
k apply -f k8s/frontend-service.yaml
k rollout status deployment/frontend-deployment --timeout="$TIMEOUT"

step "Checking the deployment"
seed=()
[ "$MODE" != demo ] || seed=(--seed)
k exec deployment/backend-deployment -- node /usr/src/app/demo/check.mjs http://frontend-service "${seed[@]}"
