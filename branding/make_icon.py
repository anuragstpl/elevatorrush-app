# Elevator Rush's icon: a lift car with its doors open and an up arrow, on warm orange.
import cairosvg

BG = "#D9561A"

def art(scale=1.0, mono=False):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    W = lambda v: v * s
    frame = "#ffffff" if mono else "#1E2A3A"
    p = []
    p.append(f'<rect x="{X(272)}" y="{X(250)}" width="{W(480)}" height="{W(620)}" rx="{W(56)}" fill="{frame}"/>')
    if not mono:
        p.append(f'<rect x="{X(322)}" y="{X(300)}" width="{W(380)}" height="{W(520)}" rx="{W(18)}" fill="#F2C14E"/>')
        p.append(f'<rect x="{X(322)}" y="{X(300)}" width="{W(110)}" height="{W(520)}" fill="#FFF3E3"/>')
        p.append(f'<rect x="{X(592)}" y="{X(300)}" width="{W(110)}" height="{W(520)}" fill="#FFF3E3"/>')
        p.append(f'<circle cx="{X(512)}" cy="{X(500)}" r="{W(44)}" fill="#E8B68C"/>')
        p.append(f'<rect x="{X(462)}" y="{X(556)}" width="{W(100)}" height="{W(200)}" rx="{W(34)}" fill="#147F7A"/>')
    else:
        p.append(f'<rect x="{X(322)}" y="{X(300)}" width="{W(380)}" height="{W(520)}" rx="{W(18)}" fill="#000000"/>')
    arrow = "#ffffff" if not mono else "#ffffff"
    p.append(f'<path d="M{X(512)} {X(90)} L{X(612)} {X(200)} H{X(412)} Z" fill="{arrow}"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.66)), "icon-bg.svg": svg("", BG), "icon-mono.svg": svg(art(0.66, mono=True))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
