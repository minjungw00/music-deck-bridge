"""Render project icons from geometric primitives, without external artwork inputs."""

import argparse
import math
from pathlib import Path

MAGENTA = "#F72575"
DARK = "#151923"
WHITE = "#FFFFFF"


def brand_canvas(size, background, square_background=False, transparent_surface=False):
    from PIL import Image, ImageDraw

    # Supersample curved edges even for the 512px export.
    scale = 4
    canvas = (512 * scale, 512 * scale)
    box = lambda values: tuple(value * scale for value in values)
    image = Image.new("RGBA", canvas, (0, 0, 0, 0))
    mask = Image.new("L", image.size)
    draw_mask = ImageDraw.Draw(mask)
    if background and not transparent_surface:
        if square_background:
            # Device key artwork fills its canvas; do not bake a guessed keycap radius.
            draw_mask.rectangle((0, 0, *canvas), fill=255)
        else:
            draw_mask.rounded_rectangle(box((8, 8, 504, 504)), radius=96 * scale, fill=255)
        # Gentle upper-left light, keeping the small-size background flat.
        surface = Image.new("RGBA", (512, 512), DARK)
        if size > 48:
            pixels = surface.load()
            for y in range(512):
                for x in range(512):
                    light = max(0, 1 - math.hypot(x - 120, y + 40) / 580)
                    pixels[x, y] = (15 + round(13 * light), 16 + round(13 * light),
                                    23 + round(15 * light), 255)
        image.paste(surface.resize(canvas, Image.Resampling.BICUBIC), mask=mask)
    draw_mask.rectangle((0, 0, *canvas), fill=0)
    draw_mask.ellipse(box((76, 72, 436, 432)), fill=255)
    disc = Image.new("RGBA", (512, 512), MAGENTA if background else WHITE)
    if background and size > 48:
        draw_disc = ImageDraw.Draw(disc)
        stops = [(72, (255, 56, 209)), (232, (255, 0, 125)), (432, (208, 0, 164))]
        for (start, first), (end, last) in zip(stops, stops[1:]):
            for y in range(start, end + 1):
                t = (y - start) / (end - start)
                color = tuple(round(a + (b - a) * t) for a, b in zip(first, last))
                draw_disc.line((0, y, 512, y), fill=color)
    image.paste(disc.resize(canvas, Image.Resampling.BICUBIC), mask=mask)
    return image, scale


def render_brand(size, background, square_background=False):
    from PIL import Image, ImageDraw

    image, scale = brand_canvas(size, background, square_background)
    box = lambda values: tuple(value * scale for value in values)
    draw = ImageDraw.Draw(image)
    ink = "white" if background else (0, 0, 0, 0)
    # Rounded triangle and paired sound waves follow the maintainer's reference.
    triangle = [(228, 206), (302, 252), (228, 298)]
    draw.polygon([box(point) for point in triangle], fill=ink)
    draw.line([box(point) for point in triangle + [triangle[0]]], fill=ink,
              width=28 * scale, joint="curve")
    for x, y in triangle:
        draw.ellipse(box((x - 14, y - 14, x + 14, y + 14)), fill=ink)
    for radius, width, angle in [(154, 26, 45), (111, 22, 35)]:
        # At 16px, one pair leaves more separation around the play triangle.
        if size <= 16 and radius == 111:
            continue
        for start, end in [(-angle, angle), (180 - angle, 180 + angle)]:
            draw.arc(box((256 - radius, 252 - radius, 256 + radius, 252 + radius)),
                     start, end, fill=ink, width=width * scale)
            for degrees in (start, end):
                centerline = radius - width / 2
                x = 256 + centerline * math.cos(math.radians(degrees))
                y = 252 + centerline * math.sin(math.radians(degrees))
                half = width / 2
                draw.ellipse(box((x - half, y - half, x + half, y + half)), fill=ink)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def render(kind, size, background, square_background=False, transparent_surface=False, glyph_only=False):
    from PIL import Image, ImageDraw

    if kind in ("brand", "nowplaying"):
        return render_brand(size, background, square_background)
    image, scale = brand_canvas(size, background, square_background, transparent_surface)
    box = lambda values: tuple(value * scale for value in values)
    # Use one circular badge and the same palette/surface as the main icon.
    # A mask makes action-list glyphs transparent cutouts in the white badge.
    glyph = Image.new("L", image.size)
    draw = ImageDraw.Draw(glyph)

    def polygon(points):
        draw.polygon([box(point) for point in points], fill=255)

    def rectangle(bounds, radius=8):
        draw.rounded_rectangle(box(bounds), radius=radius * scale, fill=255)

    def line(points, width):
        draw.line([box(point) for point in points], fill=255, width=width * scale)
        half = width / 2
        for x, y in (points[0], points[-1]):
            draw.ellipse(box((x - half, y - half, x + half, y + half)), fill=255)

    if kind == "volume_level":
        pass  # Shared badge background for the transient numeric volume image.
    elif kind == "toggle":
        polygon([(208, 168), (208, 336), (334, 252)])
    elif kind == "pause":
        rectangle((202, 174, 236, 330))
        rectangle((276, 174, 310, 330))
    elif kind.startswith("repeat_"):
        stroke = 16
        line([(174, 245), (174, 204), (331, 204)], stroke)
        line([(307, 178), (334, 204), (307, 230)], stroke)
        line([(336, 259), (336, 300), (179, 300)], stroke)
        line([(203, 274), (176, 300), (203, 326)], stroke)
        if kind == "repeat_all":
            draw.ellipse(box((243, 240, 267, 264)), fill=255)
        elif kind == "repeat_one":
            line([(246, 245), (258, 234), (258, 269)], 11)
        elif kind == "repeat_unavailable":
            # A cut across the glyph distinguishes an unavailable control from off.
            draw.line([box((174, 168)), box((338, 336))], fill=0, width=34 * scale)
            line([(174, 168), (338, 336)], 14)
    elif kind.startswith("shuffle_"):
        line([(174, 207), (217, 207), (291, 299), (334, 299)], 16)
        line([(174, 299), (217, 299), (291, 207), (334, 207)], 16)
        line([(309, 181), (335, 207), (309, 233)], 16)
        line([(309, 273), (335, 299), (309, 325)], 16)
        if kind == "shuffle_on":
            draw.ellipse(box((174, 240, 198, 264)), fill=255)
        elif kind == "shuffle_unavailable":
            draw.line([box((174, 169)), box((338, 335))], fill=0, width=34 * scale)
            line([(174, 169), (338, 335)], 14)
    elif kind.startswith("playlist"):
        for y, end in [(193, 326), (246, 253), (299, 231)]:
            line([(172, y), (end, y)], 20)
        if kind == "playlist":
            line([(269, 294), (347, 294)], 20)
            line([(308, 255), (308, 333)], 20)
        elif kind == "playlistremove":
            line([(279, 294), (351, 294)], 32 if size <= 20 else 22)
        elif kind == "playlistplay":
            polygon([(278, 234), (370, 291), (278, 348)])
        elif kind == "playlist_working":
            for x in (270, 308, 346):
                draw.ellipse(box((x - 12, 282, x + 12, 306)), fill=255)
        elif kind == "playlist_saved":
            line([(266, 294), (296, 324), (355, 260)], 20)
            draw.ellipse(box((286, 314, 306, 334)), fill=255)
        elif kind == "playlist_found":
            line([(270, 267), (299, 296), (350, 241)], 20)
            draw.ellipse(box((289, 286, 309, 306)), fill=255)
            for x in (272, 310, 348):
                draw.ellipse(box((x - 11, 325, x + 11, 347)), fill=255)
        elif kind == "playlist_exists":
            draw.ellipse(box((262, 236, 378, 352)), outline=255, width=14 * scale)
            line([(296, 294), (313, 311), (344, 276)], 13)
            draw.ellipse(box((306, 304, 320, 318)), fill=255)
        elif kind in ("playlist_failed", "playlist_requested"):
            if kind == "playlist_failed":
                line([(310, 244), (310, 298)], 22)
            else:
                draw.arc(box((273, 231, 347, 301)), 190, 436, fill=255, width=19 * scale)
                line([(277, 262), (282, 262)], 15)
                line([(323, 289), (310, 297), (310, 302)], 18)
            draw.ellipse(box((298, 324, 322, 348)), fill=255)
        else:
            raise ValueError(f"Unknown icon kind: {kind}")
    elif kind == "open":
        line([(290, 184), (174, 184), (174, 330), (330, 330), (330, 280)], 18)
        line([(242, 270), (340, 172)], 24)
        line([(280, 172), (340, 172), (340, 232)], 24)
    elif kind in ("like", "dislike", "like_selected", "dislike_selected"):
        thumb = [(212, 234), (246, 188), (254, 154), (278, 154), (292, 180),
                 (282, 224), (338, 224), (354, 242), (328, 332), (212, 332)]
        if kind.endswith("_selected"):
            polygon(thumb)
        else:
            draw.line([box(point) for point in thumb + [thumb[0]]],
                      fill=255, width=16 * scale, joint="curve")
        rectangle((158, 236, 194, 334), radius=5)
        if kind.startswith("dislike"):
            glyph = glyph.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    elif kind in ("prev", "next"):
        polygon([(170, 178), (170, 326), (286, 252)])
        rectangle((310, 178, 340, 326))
    elif kind in ("mute", "volume", "volumeup", "volumedown"):
        rectangle((142, 224, 194, 280))
        polygon([(180, 224), (244, 178), (244, 326), (180, 280)])
        if kind == "mute":
            line([(284, 220), (344, 284)], 20)
            line([(344, 220), (284, 284)], 20)
        elif kind in ("volumeup", "volumedown"):
            line([(282, 252), (354, 252)], 20)
            if kind == "volumeup":
                line([(318, 216), (318, 288)], 20)
        else:
            for bounds in [(232, 202, 312, 302), (208, 170, 360, 334)]:
                draw.arc(box(bounds), -60, 60, fill=255, width=18 * scale)
    else:
        raise ValueError(f"Unknown icon kind: {kind}")
    if kind == "prev":
        # Mirror only the symbol, retaining the shared upper-left lighting.
        glyph = glyph.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if glyph_only:
        symbol = glyph.crop(glyph.getbbox())
        centered = Image.new("L", glyph.size)
        centered.paste(symbol, ((glyph.width - symbol.width) // 2, (glyph.height - symbol.height) // 2))
        image = Image.new("RGBA", glyph.size, WHITE)
        image.putalpha(centered)
    else:
        image.paste(WHITE if background else (0, 0, 0, 0), (0, 0), glyph)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    try:
        import PIL  # noqa: F401
    except ImportError:
        parser.error("Install the optional renderer: python -m pip install Pillow==12.0.0")
    plugin = "streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs"
    outputs = {
        "store-assets/elgato/app-icon.png": ("brand", 288, True),
        f"{plugin}/plugin/icon.png": ("brand", 256, True),
        f"{plugin}/plugin/icon@2x.png": ("brand", 512, True),
        f"{plugin}/plugin/category.png": ("brand", 28, False),
        f"{plugin}/plugin/category@2x.png": ("brand", 56, False),
    }
    for size in (16, 48, 128):
        outputs[f"chrome-extension/icons/{size}.png"] = ("brand", size, True)
    for kind in ("nowplaying", "toggle", "prev", "next", "mute", "volumeup", "volumedown", "volume", "open", "playlist", "playlistremove", "playlistplay", "like", "dislike"):
        for name, size, background in [("icon", 20, False), ("key", 72, True)]:
            for suffix, scale in [("", 1), ("@2x", 2)]:
                outputs[f"{plugin}/actions/{kind}/{name}{suffix}.png"] = (kind, size * scale, background, background)
    queue_states = {"repeat": ("none", "all", "one", "unavailable"), "shuffle": ("off", "on", "unavailable")}
    playlist_states = ("working", "saved", "found", "exists", "failed", "requested")
    for suffix, scale in [("", 1), ("@2x", 2)]:
        outputs[f"{plugin}/actions/toggle/pause{suffix}.png"] = ("pause", 72 * scale, True, True)
        for state in playlist_states:
            outputs[f"{plugin}/actions/playlist/{state}{suffix}.png"] = (f"playlist_{state}", 72 * scale, True, True)
        for action, states in queue_states.items():
            outputs[f"{plugin}/actions/{action}/icon{suffix}.png"] = (f"{action}_{states[0]}", 20 * scale, False)
            for state in states:
                outputs[f"{plugin}/actions/{action}/{state}{suffix}.png"] = (f"{action}_{state}", 72 * scale, True, True)
        for kind in ("like", "dislike"):
            outputs[f"{plugin}/actions/{kind}/selected{suffix}.png"] = (kind + "_selected", 72 * scale, True, True)
    outputs[f"{plugin}/actions/volume/level@2x.png"] = ("volume_level", 144, True, True)
    overlays = {(kind, "key"): kind for kind in ("toggle", "prev", "next", "mute", "volumeup", "volumedown",
                                                  "volume", "open", "playlist", "playlistremove", "playlistplay", "like", "dislike")}
    overlays.update({("toggle", "pause"): "pause", ("like", "selected"): "like_selected",
                     ("dislike", "selected"): "dislike_selected"})
    for state in playlist_states:
        overlays["playlist", state] = f"playlist_{state}"
    for action, states in queue_states.items():
        for state in states:
            overlays[action, state] = f"{action}_{state}"
            outputs[f"chrome-extension/icons/controls/{action}-{state}.png"] = (f"{action}_{state}", 144, True, True)
    for (action, state), kind in overlays.items():
        outputs[f"{plugin}/actions/{action}/{state}-overlay.png"] = (kind, 72, True, False, True)
    # Round popup buttons still use 2x key artwork. Transport buttons use the
    # same symbols on a transparent canvas so CSS can draw their wider surface.
    for name, kind in {"like": "like", "like-selected": "like_selected", "dislike": "dislike",
                       "dislike-selected": "dislike_selected", "mute": "mute", "volume": "volume"}.items():
        outputs[f"chrome-extension/icons/controls/{name}.png"] = (kind, 144, True, True)
    transport = {f"chrome-extension/icons/controls/{name}.png": kind for name, kind in
                 {"previous": "prev", "play": "toggle", "pause": "pause", "next": "next"}.items()}
    outputs.update({name: (kind, 144, False) for name, kind in transport.items()})
    for name, spec in outputs.items():
        target = args.output_root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        render(*spec, glyph_only=name in transport).save(target)
        print(target)


if __name__ == "__main__":
    main()
