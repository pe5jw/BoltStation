"""CPU: het schermlog groeit niet eindeloos en de socket blokkeert de interface niet."""

from renfield_plus.app import LOG_LINES, MAX_PACKETS_PER_TICK, PlusApplication


class FakeMsg:
    """Zoals upstream Msg: nieuwste regel vooraan, alles opnieuw tekenen."""

    def __init__(self):
        self.contents = [""]

    def on_update(self, message):
        self.contents.insert(0, message)


class FakeSocket:
    def __init__(self, packets):
        self.packets = list(packets)

    def recv(self, _size):
        if not self.packets:
            raise BlockingIOError
        return self.packets.pop(0)


def bare_app():
    app = object.__new__(PlusApplication)
    app.__dict__["server_msg"] = FakeMsg()
    return app


def test_log_is_capped():
    app = bare_app()
    for i in range(LOG_LINES * 3):
        app.log_info(f"regel {i}")
    assert len(app.server_msg.contents) == LOG_LINES
    assert app.server_msg.contents[0].endswith(f"regel {LOG_LINES * 3 - 1}")


def test_drains_without_blocking():
    app = bare_app()
    handled = []
    app.__dict__["network_socket"] = FakeSocket([b"a", b"b", b"c"])

    class H:
        def handle(self, payload):
            handled.append(payload)
            return None

    app.__dict__["handler"] = H()
    app.__dict__["_apply"] = lambda outcome: None
    app.server_message()
    assert handled == [b"a", b"b", b"c"]
    # lege socket: meteen terug
    app.server_message()
    assert handled == [b"a", b"b", b"c"]


def test_at_most_max_packets_per_tick():
    app = bare_app()
    handled = []
    app.__dict__["network_socket"] = FakeSocket([b"x"] * (MAX_PACKETS_PER_TICK + 5))

    class H:
        def handle(self, payload):
            handled.append(payload)

    app.__dict__["handler"] = H()
    app.__dict__["_apply"] = lambda outcome: None
    app.server_message()
    assert len(handled) == MAX_PACKETS_PER_TICK
