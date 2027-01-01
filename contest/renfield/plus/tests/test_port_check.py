"""De uitleg als de poort voor VPN-stations niet opengaat."""

import ctypes
import os
import socket
import subprocess
import sys

import pytest

from renfield_plus import port_check
from renfield_plus.stations import StationServer

NETSH = """
Protocol tcp Poortuitsluitingsbereiken

Beginpoort    Eindpoort
----------    --------
      2180        2279
     50000       50059     *

* - Beheerde poortuitsluitingen.
"""
NETSTAT = """
  Proto  Lokaal adres           Extern adres           Status          PID
  TCP    127.0.0.1:52239        0.0.0.0:0              LISTENING       7
  TCP    127.0.0.1:2239         127.0.0.1:61000        ESTABLISHED     8
  TCP    0.0.0.0:2239           0.0.0.0:0              LUISTEREN       4321
"""


def test_reads_reserved_ports():
    assert port_check.reserved_in(NETSH, 2239) == (2180, 2279)
    assert port_check.reserved_in(NETSH, 50059) == (50000, 50059)
    assert port_check.reserved_in(NETSH, 2280) is None


def test_reads_who_listens():
    assert port_check.listener_in(NETSTAT, 2239) == 4321
    assert port_check.listener_in(NETSTAT, 61000) is None


def test_explains_reserved_and_taken(monkeypatch):
    monkeypatch.setattr(sys, "platform", "win32")
    answers = {"netsh": NETSH, "netstat": "", "tasklist": '"bolttunnel.exe","4321","Console","1","9 K"\n'}
    monkeypatch.setattr(port_check, "_run", lambda *command: answers[command[0]])
    denied = PermissionError(13, "geweigerd")
    assert "2180-2279" in port_check.explain(2239, denied)
    assert "weigert deze poort" in port_check.explain(3000, denied)
    answers["netstat"] = NETSTAT
    assert port_check.explain(2239, denied).startswith("bolttunnel.exe (proces 4321)")
    answers["tasklist"] = ""
    assert port_check.explain(2239, denied).startswith("proces 4321 ")


def test_other_errors_stay_as_they_are():
    assert "iets anders" in port_check.explain(2239, OSError(99, "iets anders"))


def test_missing_program_is_no_problem():
    assert port_check._run("bestaat-niet-12345") == ""


def test_server_explains_port_in_use():
    with socket.create_server(("127.0.0.1", 0)) as taken:
        server = StationServer(taken.getsockname()[1], "127.0.0.1", feed=print).start()
        server.stop()
    assert "gebruikt deze poort al" in server.error
    if sys.platform == "win32":
        assert f"(proces {os.getpid()})" in server.error


@pytest.mark.skipif(sys.platform != "win32", reason="alleen Windows")
def test_real_windows_reservation():
    """De reservering uit de handleiding: Renfield-plus mag de poort dan zelf nog wel openen."""
    if not ctypes.windll.shell32.IsUserAnAdmin():
        pytest.skip("geen administrator")
    port = 23239
    rule = ["protocol=tcp", f"startport={port}", "numberofports=1"]
    subprocess.run(["netsh", "int", "ipv4", "add", "excludedportrange", *rule], check=True)
    try:
        assert port_check._reserved(port) == (port, port)
        server = StationServer(port, feed=print).start()
        assert server.error is None
        server.stop()
    finally:
        subprocess.run(["netsh", "int", "ipv4", "delete", "excludedportrange", *rule], check=True)
