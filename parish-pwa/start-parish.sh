#!/usr/bin/env bash
set -e

LARAVEL_DIR="$HOME/Documents/Sanctuario Del Santo Cristo Sacramental Service/parish-portal"
FRONTEND_DIR="$LARAVEL_DIR"

# Start PostgreSQL if not already running
if command -v service >/dev/null 2>&1; then
  sudo service postgresql start || true
fi

# Start frontend on port 5500 in background
cd "$FRONTEND_DIR"
python3 -m http.server 5500 --bind 127.0.0.1 >/tmp/parish-frontend-5500.log 2>&1 &
FRONTEND_PID=$!

# Clean up background frontend server when you press Ctrl+C
trap "kill $FRONTEND_PID 2>/dev/null || true" EXIT

echo "Frontend running on http://127.0.0.1:5500 (PID $FRONTEND_PID)"
echo "Starting Laravel on http://127.0.0.1:8000 ..."

# Start Laravel on port 8000 in foreground
cd "$LARAVEL_DIR"
php artisan serve --host=127.0.0.1 --port=8000
