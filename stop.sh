#!/usr/bin/env bash
# Tuntasin versi HP (Termux) — hentikan Chromium, Termux:X11, dan wake-lock.
set -u

PREFIX_DIR="${PREFIX:-/data/data/com.termux/files/usr}"

# Hentikan Chromium dalam proot (profil tuntasin-chromium).
pkill -f "tuntasin-chromium" 2>/dev/null || true
pkill -f "tuntasin/ekstensi-tuntasin" 2>/dev/null || true
sleep 1

# Hentikan Termux:X11.
pkill -f "termux-x11" 2>/dev/null || true

# Hentikan Web Monitor / panel kontrol lokal (monitor-server.mjs).
pkill -f "monitor-server.mjs" 2>/dev/null || true

if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock || true; fi

echo "Tuntasin versi HP dihentikan (Chromium, Termux:X11, monitor-server, wake-lock)."
