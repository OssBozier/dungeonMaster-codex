"""Minimal, offline libretro frontend for the Windows x64 hatariB core."""
import ctypes as c
import struct
import zlib

UINT = c.c_uint
SIZE = c.c_size_t
STRING = c.c_char_p
PTR = c.c_void_p
KEY_EVENT = c.CFUNCTYPE(None, c.c_bool, UINT, UINT, c.c_uint16)
OPTIONS = {
    b'hatarib_tos': b'<etos192uk>', b'hatarib_machine': b'0',
    b'hatarib_memory': b'1024', b'hatarib_emutos_framerate': b'1',
    b'hatarib_fast_floppy': b'0', b'hatarib_save_floppy': b'0',
    b'hatarib_readonly_floppy': b'1', b'hatarib_host_mouse': b'1',
    b'hatarib_mouse_port': b'1', b'hatarib_host_keyboard': b'1',
    b'hatarib_borders': b'0', b'hatarib_statusbar': b'0',
    b'hatarib_show_welcome': b'0', b'hatarib_boot_alert': b'0',
}


class Game(c.Structure):
    _fields_ = [('path', STRING), ('data', STRING), ('size', SIZE), ('meta', STRING)]


def png(width, height, rgb):
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))

    header = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    stride = width * 3
    rows = b''.join(b'\0' + rgb[i:i + stride] for i in range(0, len(rgb), stride))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))


class Hatari:
    def __init__(self, core, stx, output, scratch):
        self.core = dll = c.CDLL(str(core))
        self.output = output
        self.scratch = str(scratch).encode()
        self.buttons = (0, 0, 0, 0)
        self.keys = set()
        self.event = None
        self.frame = None
        # Keep each callback alive for the lifetime of the native library.
        self.callbacks = {
            'environment': c.CFUNCTYPE(c.c_bool, UINT, PTR)(self.environment),
            'video_refresh': c.CFUNCTYPE(None, PTR, UINT, UINT, SIZE)(self.video),
            'audio_sample': c.CFUNCTYPE(None, c.c_int16, c.c_int16)(lambda l, r: None),
            'audio_sample_batch': c.CFUNCTYPE(SIZE, PTR, SIZE)(lambda data, n: n),
            'input_poll': c.CFUNCTYPE(None)(lambda: None),
            'input_state': c.CFUNCTYPE(c.c_int16, UINT, UINT, UINT, UINT)(self.input_state),
        }
        for name, cb in self.callbacks.items():
            getattr(dll, 'retro_set_' + name)(cb)
        dll.retro_serialize_size.restype = SIZE
        dll.retro_load_game.restype = c.c_bool
        for function in (dll.retro_serialize, dll.retro_unserialize):
            function.argtypes = (PTR, SIZE)
            function.restype = c.c_bool
        dll.retro_init()
        # Never give the core the path to the user's original image.
        self.game = Game(str(scratch / 'dm.stx').encode(), stx, len(stx), None)
        if not dll.retro_load_game(c.byref(self.game)):
            dll.retro_deinit()
            raise RuntimeError('hatariB failed to load the STX')
        self.size = dll.retro_serialize_size()
        self.buffer = c.create_string_buffer(self.size)

    def close(self):
        self.core.retro_unload_game()
        self.core.retro_deinit()

    def environment(self, cmd, data):
        if cmd in (9, 30, 31):  # system, assets, saves
            c.cast(data, c.POINTER(STRING))[0] = self.scratch
        elif cmd == 10:  # XRGB8888
            return c.cast(data, c.POINTER(UINT))[0] == 1
        elif cmd == 12:
            self.event = KEY_EVENT(c.cast(data, c.POINTER(PTR))[0])
        elif cmd == 15:  # GET_VARIABLE
            variable = c.cast(data, c.POINTER(STRING))
            if variable[0] not in OPTIONS:
                return False
            variable[1] = OPTIONS[variable[0]]
        elif cmd == 17:
            c.cast(data, c.POINTER(c.c_bool))[0] = False
        elif cmd not in (6, 11, 13, 16, 18, 32, 35, 37):
            return False
        return True

    def video(self, data, w, h, pitch):
        if data:
            self.frame = w, h, pitch, c.string_at(data, pitch * h)

    def shot(self, name):
        w, h, pitch, data = self.frame
        pixels = b''.join(data[i:i + 4*w] for i in range(0, len(data), pitch))
        rgb = bytearray(3*w*h)
        for i in range(3):
            rgb[i::3] = pixels[2-i::4]
        (self.output / (name + '.png')).write_bytes(png(w, h, rgb))

    def input_state(self, port, device, index, code):
        if device == 2 and port == 0 and code < len(self.buttons):
            return self.buttons[code]
        if device == 3:
            return int(code in self.keys)
        return 0

    def run(self, frames, buttons=(0, 0, 0, 0)):
        self.buttons = buttons
        for _ in range(frames):
            self.core.retro_run()

    def key(self, code):
        self.keys.add(code)
        self.event(True, code, 0, 0)
        self.run(4)
        self.keys.remove(code)
        self.event(False, code, 0, 0)
        self.run(15)

    def move(self, dx, dy):
        while dx or dy:
            x, y = [max(-25, min(25, i)) for i in (dx, dy)]
            self.run(1, (x, y, 0, 0))
            dx -= x
            dy -= y
        self.run(6)

    def click(self, right=False):
        self.run(4, (0, 0, int(not right), int(right)))
        self.run(12)

    def snapshot(self):
        if not self.core.retro_serialize(self.buffer, self.size):
            raise RuntimeError('Could not read emulator state')
        return self.buffer.raw

    def restore(self, saved):
        if not self.core.retro_unserialize(saved, len(saved)):
            raise RuntimeError('Could not restore emulator state')
