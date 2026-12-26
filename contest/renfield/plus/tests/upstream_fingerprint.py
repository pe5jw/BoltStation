"""Hulpcode: vingerafdruk van de upstream-functies die wij overschrijven."""

import hashlib
import inspect
from importlib.metadata import version

from renfield.__main__ import Application, ContactsInfo, ScoringInfo
from renfield.lib.database import DataBase

from renfield_plus.app import PlusApplication
from renfield_plus.db import SafeDataBase

# Functies van Application die PlusApplication vervangt of waarop hij steunt.
APPLICATION_OVERRIDDEN = [
    "server_message",
    "log_info",
    "update_contacts_window",
    "update_scoring_window",
]
APPLICATION_RELIED_ON = [
    "__init__",
    "on_mount",
    "update_contest_window",
    "update_operators_window",
    "send_pulse",
    "send_contest_request",
]
# Widgets die PlusApplication rechtstreeks met vooraf berekende cijfers voedt.
WIDGETS_RELIED_ON = {
    "ContactsInfo.on_update": ContactsInfo.on_update,
    "ScoringInfo.on_update": ScoringInfo.on_update,
}
# Upstream-methoden die SafeDataBase bewust ongewijzigd erft.
DATABASE_INHERITED_OK = [
    "__init__",
    "row_factory",
    "create_sn_table",
    "seed_sn",
    "wipe_sn_table",
    "exec_sql",
    "exec_sql_mult",
    "reset_database",
    "create_dxlog_table",
]


def _digest(func) -> str:
    source = inspect.getsource(func)
    normalised = "\n".join(line.rstrip() for line in source.strip().splitlines())
    return hashlib.sha256(normalised.encode()).hexdigest()[:16]


def current() -> dict:
    functions = {}
    for name in APPLICATION_OVERRIDDEN + APPLICATION_RELIED_ON:
        functions[f"Application.{name}"] = _digest(getattr(Application, name))
    for name, func in WIDGETS_RELIED_ON.items():
        functions[name] = _digest(func)
    for name, member in inspect.getmembers(DataBase, inspect.isfunction):
        functions[f"DataBase.{name}"] = _digest(member)
    return {"version": version("renfield"), "functions": functions}


def database_methods_we_override() -> set:
    return {
        name
        for name, _ in inspect.getmembers(DataBase, inspect.isfunction)
        if name in SafeDataBase.__dict__
    }


def database_methods_not_overridden() -> set:
    upstream = {name for name, _ in inspect.getmembers(DataBase, inspect.isfunction)}
    return upstream - database_methods_we_override() - set(DATABASE_INHERITED_OK)


def application_overrides_exist() -> bool:
    return all(name in PlusApplication.__dict__ for name in APPLICATION_OVERRIDDEN)
