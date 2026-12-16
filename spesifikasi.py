#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Cek spesifikasi server & dependensi yang dibutuhkan project WheelsKopi.

Jalankan: python3 spesifikasi.py
"""

from __future__ import print_function

import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
TIMEOUT = 8


def run(cmd, shell=False):
    try:
        p = subprocess.run(
            cmd,
            shell=shell,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=TIMEOUT,
            check=False,
        )
        out = p.stdout
        if isinstance(out, bytes):
            out = out.decode("utf-8", errors="replace")
        return out.strip()
    except Exception as e:
        return "error: %s" % e


def which(name):
    return shutil.which(name) or ""


def first_line(text):
    for line in (text or "").splitlines():
        line = line.strip()
        if line:
            return line
    return ""


def read_file(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except Exception:
        return ""


def table(title, rows, headers=("Item", "Nilai")):
    rows = [(str(a), str(b)) for a, b in rows]
    w1 = max([len(headers[0])] + [len(r[0]) for r in rows] + [4])
    w2 = max([len(headers[1])] + [len(r[1]) for r in rows] + [4])
    line = "+-" + ("-" * w1) + "-+-" + ("-" * w2) + "-+"
    out = [title, line, "| " + headers[0].ljust(w1) + " | " + headers[1].ljust(w2) + " |", line]
    for a, b in rows:
        out.append("| " + a.ljust(w1) + " | " + b.ljust(w2) + " |")
    out.append(line)
    return "\n".join(out)


def status(ok, detail=""):
    mark = "OK" if ok else "TIDAK ADA"
    return ("%s%s" % (mark, (" - " + detail) if detail else ""))


def mem_info():
    # Linux /proc/meminfo
    data = read_file("/proc/meminfo")
    info = {}
    for key in ("MemTotal", "MemAvailable", "MemFree", "SwapTotal", "SwapFree"):
        m = re.search(r"^%s:\s+(\d+)\s+kB" % key, data, re.M)
        if m:
            info[key] = int(m.group(1)) // 1024
    if info.get("MemTotal"):
        used = info["MemTotal"] - info.get("MemAvailable", info.get("MemFree", 0))
        return "%d MiB total, %d MiB pakai, %d MiB tersedia | Swap %d/%d MiB pakai" % (
            info.get("MemTotal", 0),
            used,
            info.get("MemAvailable", info.get("MemFree", 0)),
            info.get("SwapTotal", 0) - info.get("SwapFree", 0),
            info.get("SwapTotal", 0),
        )
    return "tidak terbaca"


def disk_info():
    paths = ["/", "/volume1", ROOT]
    seen = set()
    rows = []
    for p in paths:
        if not os.path.exists(p):
            continue
        try:
            st = os.statvfs(p)
        except Exception:
            continue
        key = (st.f_fsid, st.f_blocks)
        if key in seen:
            continue
        seen.add(key)
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        used = total - free
        pct = (used * 100 // total) if total else 0
        rows.append("%s = %.1fG total, %.1fG pakai, %.1fG free (%d%%)" % (p, total/1e9, used/1e9, free/1e9, pct))
    return rows or ["tidak terbaca"]


def cpu_info():
    data = read_file("/proc/cpuinfo")
    m = re.search(r"(?m)^(model name|Hardware|Processor)\s*:\s*(.+)$", data)
    model = m.group(2).strip() if m else platform.processor() or platform.machine()
    cores = len(re.findall(r"(?m)^processor\s*:", data)) or os.cpu_count() or 0
    return model, cores


def os_info():
    # Synology
    syno_ver = read_file("/etc.defaults/VERSION")
    syno_info = read_file("/etc.defaults/synoinfo.conf")
    if syno_ver:
        kv = {}
        for line in syno_ver.splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                kv[k.strip()] = v.strip().strip('"')
        name = kv.get("os_name", "DSM")
        ver = kv.get("productversion") or (kv.get("majorversion", "") + "." + kv.get("minorversion", ""))
        build = kv.get("buildnumber", "")
        model = ""
        mm = re.search(r'(?m)^upnpmodelname="([^"]+)"', syno_info)
        if mm:
            model = mm.group(1)
        return "%s %s-%s%s" % (name, ver, build, (" (%s)" % model) if model else "")
    # generic
    osr = read_file("/etc/os-release")
    m = re.search(r'(?m)^PRETTY_NAME="?([^"\n]+)"?', osr)
    if m:
        return m.group(1)
    return platform.platform()


def cmd_version(cmd, args=None):
    path = which(cmd)
    if not path:
        return False, "tidak ditemukan"
    out = run([cmd] + (args or ["--version"]))
    return True, first_line(out) or "ada (%s)" % path


def detect_port(port):
    # /proc/net/tcp is hex; easier use ss/netstat fallback
    out = run("ss -ltnH 2>/dev/null || netstat -ltn 2>/dev/null", shell=True)
    pat = r"[:\.]%s\s" % port
    for line in out.splitlines():
        if re.search(pat, line):
            return True
    return False


def project_needs():
    needs = []
    # frontend
    pkg = read_file(os.path.join(ROOT, "package.json"))
    if pkg:
        try:
            p = json.loads(pkg)
            deps = p.get("dependencies", {})
            needs.append(("Frontend", "Next.js %s, React %s (Node.js >= 20 disarankan)" % (deps.get("next", "?"), deps.get("react", "?"))))
        except Exception:
            needs.append(("Frontend", "package.json terbaca tapi gagal diparse"))
    # backend
    gomod = read_file(os.path.join(ROOT, "backend", "go.mod"))
    if gomod:
        mg = re.search(r"(?m)^go\s+([0-9.]+)", gomod)
        gover = mg.group(1) if mg else "?"
        needs.append(("Backend", "Go %s (lihat backend/go.mod)" % gover))
        # key deps
        for mod, label in [
            ("github.com/jackc/pgx", "PostgreSQL driver (pgx)"),
            ("github.com/redis/go-redis", "Redis client"),
            ("github.com/coder/websocket", "WebSocket (coder/websocket)"),
            ("github.com/golang-jwt/jwt", "JWT"),
        ]:
            if mod in gomod:
                needs.append(("Backend dep", label))
    envx = read_file(os.path.join(ROOT, "backend", ".env.example"))
    if envx:
        needs.append(("Backend runtime", "PostgreSQL, Redis, SMTP (OTP mail), Cloudinary (opsional)"))
        m = re.search(r"(?m)^PORT=(\d+)", envx)
        if m:
            needs.append(("Backend port", m.group(1) + " (default dari .env.example)"))
    return needs


def check_postgate():
    # cek proses/binary/nama layanan umum
    proc = run("ps w 2>/dev/null | grep -i postgate | grep -v grep || true", shell=True)
    binp = which("postgate")
    found_files = []
    for base in ("/usr/local/bin", "/opt", "/volume1", ROOT):
        if os.path.isdir(base):
            try:
                for name in os.listdir(base):
                    if "postgate" in name.lower():
                        found_files.append(os.path.join(base, name))
            except Exception:
                pass
    if proc.strip():
        return "TERDETEKSI (proses jalan): %s" % first_line(proc)
    if binp:
        return "TERDETEKSI (binary): %s" % binp
    if found_files:
        return "TERDETEKSI (file): %s" % ", ".join(found_files[:3])
    return "tidak terdeteksi"


def golang_assessment():
    has_go, gover = cmd_version("go", ["version"])
    gomod = read_file(os.path.join(ROOT, "backend", "go.mod"))
    mg = re.search(r"(?m)^go\s+([0-9.]+)", gomod)
    need = mg.group(1) if mg else ""
    arch = platform.machine().lower()
    osname = platform.system().lower()
    rows = []
    rows.append(("Go terinstall", status(has_go, gover)))
    rows.append(("Kebutuhan project", "Go %s (backend/go.mod)" % (need or "tidak terbaca")))
    rows.append(("Arsitektur/OS", "%s / %s" % (arch, osname)))
    # rough compatibility
    supported = arch in ("x86_64", "amd64", "aarch64", "arm64", "armv7l", "armv6l")
    rows.append(("Arsitektur didukung Go", "YA" if supported else "PERLU CEK MANUAL"))
    if has_go and need:
        # extract major.minor
        cur = re.search(r"go(\d+\.\d+(?:\.\d+)?)", gover)
        if cur:
            rows.append(("Kecocokan versi", "terinstall %s, project minta %s (pastikan >= kebutuhan)" % (cur.group(1), need)))
    if not has_go:
        rows.append(("Saran install", "download tarball Go resmi untuk linux-%s lalu tar ke /usr/local/go" % ("arm64" if arch in ("aarch64", "arm64") else "amd64" if arch in ("x86_64", "amd64") else arch)))
        rows.append(("Catatan", "butuh ruang disk & izin tulis; di Synology biasanya tar manual ke /usr/local atau /volume1/@appstore"))
    return rows


def main():
    host = socket.gethostname()
    model, cores = cpu_info()
    print("")
    print("WHEELSKOPI - CEK SPESIFIKASI SERVER")
    print("Host: %s" % host)
    print("Waktu cek: %s" % run("date '+%Y-%m-%d %H:%M:%S %Z'", shell=True))
    print("")

    # 1) spesifikasi server
    spec_rows = [
        ("Hostname", host),
        ("OS", os_info()),
        ("Kernel", platform.release() + " " + platform.version()),
        ("Arsitektur", platform.machine()),
        ("CPU", model),
        ("CPU Core", str(cores)),
        ("RAM/Swap", mem_info()),
        ("Uptime", first_line(run("uptime")) or run("cat /proc/uptime", shell=True)),
        ("Python (script ini)", sys.version.split()[0] + " (" + sys.executable + ")"),
    ]
    print(table("SPESIFIKASI SERVER", spec_rows))
    print("")

    # disk
    disk_rows = [("Disk %d" % (i + 1), d) for i, d in enumerate(disk_info())]
    print(table("STORAGE / DISK", disk_rows))
    print("")

    # 2) kebutuhan project
    needs = project_needs()
    if not needs:
        needs = [("Info", "jalankan dari root project WheelsKopi agar deteksi kebutuhan akurat")]
    print(table("KEBUTUHAN PROJECT (dari repo)", needs))
    print("")

    # 3) paket/tools
    checks = [
        ("Node.js", "node", ["-v"]),
        ("npm", "npm", ["-v"]),
        ("pnpm", "pnpm", ["-v"]),
        ("Go (golang)", "go", ["version"]),
        ("Python3", "python3", ["--version"]),
        ("pip3", "pip3", ["--version"]),
        ("PostgreSQL client (psql)", "psql", ["--version"]),
        ("Postgres server", "postgres", ["--version"]),
        ("Redis server", "redis-server", ["--version"]),
        ("Redis CLI", "redis-cli", ["--version"]),
        ("Git", "git", ["--version"]),
        ("Docker", "docker", ["--version"]),
        ("Docker Compose", "docker-compose", ["--version"]),
        ("Make", "make", ["--version"]),
        ("curl", "curl", ["--version"]),
        ("Nginx", "nginx", ["-v"]),
    ]
    tool_rows = []
    for label, cmd, args in checks:
        ok, ver = cmd_version(cmd, args)
        tool_rows.append((label, status(ok, ver)))
    print(table("PACKAGE / TOOL TERINSTALL", tool_rows))
    print("")

    # 4) layanan/port penting
    service_rows = []
    # redis ping
    redis_ping = run(["redis-cli", "ping"]) if which("redis-cli") else "redis-cli tidak ada"
    service_rows.append(("Redis PING", redis_ping or "(tidak ada respon)"))
    service_rows.append(("Port 3000 (Next.js dev)", "LISTEN" if detect_port(3000) else "tidak listen"))
    service_rows.append(("Port 8088 (Backend default)", "LISTEN" if detect_port(8088) else "tidak listen"))
    service_rows.append(("Port 5432 (PostgreSQL)", "LISTEN" if detect_port(5432) else "tidak listen"))
    service_rows.append(("Port 6379 (Redis)", "LISTEN" if detect_port(6379) else "tidak listen"))
    service_rows.append(("Port 80/443 (Web)", ("80:" + ("LISTEN" if detect_port(80) else "tidak")) + " / 443:" + ("LISTEN" if detect_port(443) else "tidak")))
    service_rows.append(("Postgate", check_postgate()))
    print(table("LAYANAN / PORT / KONFLIK", service_rows))
    print("")

    # 5) golang readiness
    print(table("CEK GOLANG (untuk backend WheelsKopi)", golang_assessment()))
    print("")

    # 6) ringkasan
    has_node, nodev = cmd_version("node", ["-v"])
    has_go, gov = cmd_version("go", ["version"])
    has_psql, psqlv = cmd_version("psql", ["--version"])
    has_redis, redisv = cmd_version("redis-server", ["--version"])
    has_git, gitv = cmd_version("git", ["--version"])
    summary = [
        ("Node.js untuk frontend", "SIAP" if has_node else "BELUM (perlu Node.js)"),
        ("Go untuk backend", "SIAP" if has_go else "BELUM (Go belum terinstall)"),
        ("PostgreSQL", "ADA" if has_psql else "BELUM TERLIHAT"),
        ("Redis", "ADA" if has_redis else "BELUM TERLIHAT"),
        ("Git", "ADA" if has_git else "BELUM (opsional, berguna untuk deploy)"),
        ("Postgate konflik", "AMAN (tidak terdeteksi)" if check_postgate().startswith("tidak") else "CEK DULU"),
    ]
    # fix tuple typo guard
    summary = [(a, b) for a, b in summary]
    print(table("RINGKASAN KESIAPAN", summary))
    print("")
    print("Catatan: jalankan di server target. Untuk WheelsKopi: frontend butuh Node/npm; backend butuh Go + PostgreSQL + Redis.")


if __name__ == "__main__":
    main()
