#!/usr/bin/env bash
# run.sh — Set up and launch Open Language
#
# Usage:
#   ./run.sh            # install everything (if needed) then start all services
#   ./run.sh --setup    # install only, don't start
#   ./run.sh --start    # start only (assumes setup already done)
#   ./run.sh --prod     # production mode: build frontend, serve everything from port 8000

set -euo pipefail

# ── Colours ─────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
ts()      { date '+%H:%M:%S'; }
info()    { echo -e "${CYAN}[open-language]${NC} $(ts) $*"; }
success() { echo -e "${GREEN}[open-language]${NC} $(ts) $*"; }
warn()    { echo -e "${YELLOW}[open-language]${NC} $(ts) $*"; }
die()     { echo -e "${RED}[open-language] ERROR:${NC} $(ts) $*" >&2; exit 1; }
add_timestamps() { while IFS= read -r line; do printf '%s %s\n' "$(date '+%H:%M:%S')" "$line"; done; }

# ── Defaults ─────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/backend"
FRONTEND_DIR="$SCRIPT_DIR/frontend"
VENV="$BACKEND_DIR/.venv"
VOICE_DIR="${OPEN_LANGUAGE_VOICE_DIR:-$HOME/.local/share/piper-voices}"
TTS_VOICE="${OPEN_LANGUAGE_TTS_VOICE:-es_ES-davefx-medium}"
OLLAMA_MODEL="${OLLAMA_MODEL:-llama3.1:8b}"
NODE_VERSION="${OPEN_LANGUAGE_NODE_VERSION:-22}"
NVM_VERSION="v0.40.3"
ASSUME_YES=false

usage() {
  echo ""
  echo "  Usage: ./run.sh [options]"
  echo ""
  echo "  Options:"
  echo "    (none)     Install dependencies if needed, then start in dev mode"
  echo "    --setup    Install dependencies only (venv, npm, model, voice)"
  echo "    --start    Start services only (skip install)"
  echo "    --prod     Production build + single-port server on :8000"
  echo "    --yes, -y  Install missing prerequisites (apt, nvm, Ollama) without asking"
  echo "    --help     Show this message"
  echo ""
  echo "  Missing prerequisites are installed for you after a confirmation:"
  echo "    apt: python3, python3-venv, curl, ffmpeg, espeak-ng"
  echo "    nvm + Node $NODE_VERSION, and Ollama (official install script)"
  echo ""
}

MODE="all"
PROD=false

if [[ $# -eq 0 ]]; then
  usage
fi

for arg in "$@"; do
  case "$arg" in
    --setup) MODE="setup" ;;
    --start) MODE="start" ;;
    --prod)  PROD=true ;;
    --yes|-y) ASSUME_YES=true ;;
    --help|-h) usage; exit 0 ;;
    *) usage; die "Unknown argument: $arg" ;;
  esac
done

# ── Prerequisites: detect, then offer to install what is missing ──────────────
confirm() {
  [[ "$ASSUME_YES" == true ]] && return 0
  [[ -t 0 ]] || return 1
  local answer
  read -r -p "$(echo -e "${YELLOW}[open-language]${NC} $1 [y/N] ")" answer
  [[ "$answer" =~ ^[Yy]$ ]]
}

has_python() { python3 -c 'import sys; sys.exit(sys.version_info < (3,11))' 2>/dev/null; }
has_venv_support() { python3 -c 'import ensurepip, venv' 2>/dev/null; }
has_node() { command -v node &>/dev/null && [[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]]; }

missing_apt_packages() {
  has_python || echo python3
  has_venv_support || echo python3-venv
  command -v curl &>/dev/null || command -v wget &>/dev/null || echo curl
  command -v ffmpeg &>/dev/null || echo ffmpeg
  command -v espeak-ng &>/dev/null || echo espeak-ng
}

install_apt_packages() {
  local packages=("$@")
  command -v apt-get &>/dev/null \
    || die "Missing: ${packages[*]}. This is not an apt system, so install them with your package manager and re-run."
  confirm "Install with apt (uses sudo): ${packages[*]}?" \
    || die "Missing: ${packages[*]}. Install them (sudo apt install ${packages[*]}) or re-run with --yes."
  sudo apt-get update -qq
  sudo apt-get install -y "${packages[@]}"
}

load_nvm() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  [[ -s "$NVM_DIR/nvm.sh" ]] || return 1
  set +u; . "$NVM_DIR/nvm.sh"; set -u
}

install_node_with_nvm() {
  confirm "Install Node $NODE_VERSION with nvm (downloads nvm $NVM_VERSION from GitHub if needed)?" \
    || die "Node 20+ is required. Install it (e.g. nvm install $NODE_VERSION) or re-run with --yes."
  if ! load_nvm; then
    curl -fsSo- "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_VERSION}/install.sh" | bash
    load_nvm || die "nvm installed but could not be loaded from $NVM_DIR."
  fi
  set +u; nvm install "$NODE_VERSION"; nvm use "$NODE_VERSION"; set -u
}

install_ollama() {
  confirm "Install Ollama with its official script (https://ollama.com/install.sh, uses sudo)?" \
    || die "Ollama is required. See https://ollama.ai/download or re-run with --yes."
  curl -fsSL https://ollama.com/install.sh | sh
}

check_prereqs() {
  info "Checking prerequisites..."
  local packages
  mapfile -t packages < <(missing_apt_packages)
  [[ ${#packages[@]} -eq 0 ]] || install_apt_packages "${packages[@]}"
  has_node || { load_nvm && has_node; } || install_node_with_nvm
  has_node || die "Node 20+ is still not on PATH. Open a new shell and re-run."
  command -v ollama &>/dev/null || install_ollama
  success "All prerequisites found."
}

# ── Backend setup ─────────────────────────────────────────────────────────────
# A venv left behind by an interrupted run has no pip; rebuild it rather than trust it.
ensure_venv() {
  [[ -x "$VENV/bin/pip" ]] && return
  [[ -e "$VENV" ]] && warn "Python virtual environment is incomplete; recreating it."
  rm -rf "$VENV"
  info "Creating Python virtual environment..."
  python3 -m venv "$VENV" || { rm -rf "$VENV"; die "Could not create the virtual environment (is python3-venv installed?)."; }
}

setup_backend() {
  info "Setting up backend..."

  ensure_venv

  info "Installing Python dependencies..."
  "$VENV/bin/pip" install --quiet --upgrade pip
  "$VENV/bin/pip" install --quiet -e "$BACKEND_DIR/.[dev]"

  # Copy .env if missing
  if [[ ! -f "$BACKEND_DIR/.env" && -f "$SCRIPT_DIR/.env.example" ]]; then
    cp "$SCRIPT_DIR/.env.example" "$BACKEND_DIR/.env"
    info "Created backend/.env from .env.example — edit it to customise settings."
  fi

  success "Backend ready."
}

# ── Frontend setup ────────────────────────────────────────────────────────────
setup_frontend() {
  info "Installing frontend dependencies..."
  npm --prefix "$FRONTEND_DIR" install --silent
  success "Frontend ready."
}

# ── Ollama model ──────────────────────────────────────────────────────────────
setup_ollama_model() {
  if ollama list 2>/dev/null | grep -qE "^${OLLAMA_MODEL}[[:space:]]"; then
    info "Ollama model '$OLLAMA_MODEL' already present."
  else
    info "Pulling Ollama model '$OLLAMA_MODEL' (this may take a while)..."
    ollama pull "$OLLAMA_MODEL"
    success "Model '$OLLAMA_MODEL' ready."
  fi
}

# ── Piper voices ──────────────────────────────────────────────────────────────
# The voice list comes from the language data files (backend/app/language_data/languages/),
# so adding a practice language never edits this script.
download_voice() {
  local voice="$1"
  local onnx="$VOICE_DIR/${voice}.onnx"
  local json="$VOICE_DIR/${voice}.onnx.json"

  if [[ -f "$onnx" && -f "$json" ]]; then
    info "Piper voice '$voice' already present."
    return
  fi

  info "Downloading Piper voice '$voice'..."

  # Derive the HuggingFace path from the voice name: lang_REGION-name-quality
  # e.g. es_ES-davefx-medium → es/es_ES/davefx/medium/
  local lang="${voice%%_*}"
  local region="${voice%%-*}"
  local rest="${voice#*-}"
  local name="${rest%-*}"
  local quality="${rest##*-}"
  local hf_base="https://huggingface.co/rhasspy/piper-voices/resolve/main/${lang}/${region}/${name}/${quality}"

  if command -v wget &>/dev/null; then
    wget -q -P "$VOICE_DIR" "${hf_base}/${voice}.onnx" \
      && wget -q -P "$VOICE_DIR" "${hf_base}/${voice}.onnx.json" \
      || { rm -f "$onnx" "$json"; die "Failed to download Piper voice '$voice'. Check the voice name and your network connection."; }
  elif command -v curl &>/dev/null; then
    curl -sSL --fail -o "$onnx" "${hf_base}/${voice}.onnx" \
      && curl -sSL --fail -o "$json" "${hf_base}/${voice}.onnx.json" \
      || { rm -f "$onnx" "$json"; die "Failed to download Piper voice '$voice'. Check the voice name and your network connection."; }
  else
    die "Neither wget nor curl found. Install one, then re-run setup."
  fi

  success "Piper voice '$voice' downloaded."
}

setup_piper_voices() {
  local keys PIPER_VOICES
  keys="$(cd "$BACKEND_DIR" && "$VENV/bin/python" -m app.language_data voice-keys)" \
    || die "Could not read the voice list from the language data files (python -m app.language_data voice-keys)."
  [[ -n "$keys" ]] || die "The language data files list no voices."
  mapfile -t PIPER_VOICES <<< "$keys"
  mkdir -p "$VOICE_DIR"
  for voice in "${PIPER_VOICES[@]}"; do
    download_voice "$voice"
  done
}

# ── Launch services (dev mode) ────────────────────────────────────────────────
PIDS=()

cleanup() {
  echo ""
  info "Shutting down..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  info "Done."
}

start_dev() {
  trap cleanup INT TERM

  # Ollama
  if ! pgrep -x ollama &>/dev/null; then
    info "Starting Ollama..."
    ollama serve > >(add_timestamps >> /tmp/open-language-ollama.log) 2>&1 &
    PIDS+=($!)
    sleep 1   # give it a moment to bind
  else
    info "Ollama already running."
  fi

  # Backend
  info "Starting backend on http://localhost:8000 ..."
  cd "$BACKEND_DIR"
  PYTHONPATH="$BACKEND_DIR" \
    "$VENV/bin/uvicorn" app.main:app --reload --port 8000 \
    > >(add_timestamps >> /tmp/open-language-backend.log) 2>&1 &
  PIDS+=($!)

  # Frontend
  info "Starting frontend on http://localhost:5173 ..."
  npm --prefix "$FRONTEND_DIR" run dev -- --port 5173 \
    > >(add_timestamps >> /tmp/open-language-frontend.log) 2>&1 &
  PIDS+=($!)

  success "All services started."
  echo ""
  echo -e "  ${GREEN}App:${NC}      http://localhost:5173"
  echo -e "  ${GREEN}API:${NC}      http://localhost:8000/api"
  echo -e "  ${GREEN}Logs:${NC}     /tmp/open-language-{backend,frontend,ollama}.log"
  echo ""
  echo -e "  Press ${YELLOW}Ctrl+C${NC} to stop."
  echo ""

  wait
}

# ── Launch (production mode) ──────────────────────────────────────────────────
start_prod() {
  trap cleanup INT TERM

  info "Building frontend..."
  npm --prefix "$FRONTEND_DIR" run build

  # Ollama
  if ! pgrep -x ollama &>/dev/null; then
    info "Starting Ollama..."
    ollama serve > >(add_timestamps >> /tmp/open-language-ollama.log) 2>&1 &
    PIDS+=($!)
    sleep 1
  fi

  info "Starting server on http://localhost:8000 ..."
  cd "$BACKEND_DIR"
  PYTHONPATH="$BACKEND_DIR" OPEN_LANGUAGE_MODE=production \
    "$VENV/bin/uvicorn" app.main:app --host 0.0.0.0 --port 8000 \
    > >(add_timestamps >> /tmp/open-language-backend.log) 2>&1 &
  PIDS+=($!)

  success "Production server started."
  echo ""
  echo -e "  ${GREEN}App:${NC}  http://localhost:8000"
  echo -e "  ${GREEN}Log:${NC}  /tmp/open-language-backend.log"
  echo ""
  echo -e "  Press ${YELLOW}Ctrl+C${NC} to stop."
  echo ""

  wait
}

# ── Main ──────────────────────────────────────────────────────────────────────
cd "$SCRIPT_DIR"

if [[ "$MODE" == "all" || "$MODE" == "setup" ]]; then
  check_prereqs
  setup_backend
  setup_frontend
  setup_ollama_model
  setup_piper_voices
  [[ "$MODE" == "setup" ]] && { success "Setup complete."; exit 0; }
fi

if [[ "$PROD" == true ]]; then
  start_prod
elif [[ "$MODE" == "start" || "$MODE" == "all" ]]; then
  start_dev
fi
