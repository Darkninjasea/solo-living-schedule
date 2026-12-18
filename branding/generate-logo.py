"""Generates the Day Dial logo (logo.svg) and its small-size variant (favicon.svg)."""
import math, sys
def pt(cx,cy,r,deg):
    a=math.radians(deg); return (cx + r*math.sin(a), cy - r*math.cos(a))
def arc(cx,cy,r,a0,a1):
    s=pt(cx,cy,r,a0); e=pt(cx,cy,r,a1); large=1 if (a1-a0)>180 else 0
    return f"M{s[0]:.2f} {s[1]:.2f}A{r} {r} 0 {large} 1 {e[0]:.2f} {e[1]:.2f}"
TILE='''<defs>
    <linearGradient id="sls-tile" x1="10" y1="2" x2="54" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#182A40"/><stop offset="1" stop-color="#0B1220"/>
    </linearGradient>
    <linearGradient id="sls-rim" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#65D9FF" stop-opacity="0.42"/>
      <stop offset="0.5" stop-color="#65D9FF" stop-opacity="0.08"/>
      <stop offset="1" stop-color="#65D9FF" stop-opacity="0.03"/>
    </linearGradient>
    <radialGradient id="sls-glow" cx="{gx:.2f}" cy="{gy:.2f}" r="12" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#65D9FF" stop-opacity="0.7"/><stop offset="1" stop-color="#65D9FF" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#sls-tile)"/>
  <rect x="2.5" y="2.5" width="59" height="59" rx="17.5" stroke="url(#sls-rim)"/>'''
def mark(hour, segmented=True):
    cx=cy=32; r=17.5
    now=hour*15
    node=pt(cx,cy,r,now)
    out=[TILE.format(gx=node[0],gy=node[1])]
    if segmented:
        gap=4.2
        for i in range(24):
            a0=i*15+gap/2; a1=(i+1)*15-gap/2
            if i < hour:
                op = 0.34 + 0.66*((i+1)/hour)**1.4
                out.append(f'<path d="{arc(cx,cy,r,a0,a1)}" stroke="#65D9FF" stroke-opacity="{op:.2f}" stroke-width="4.6"/>')
            else:
                out.append(f'<path d="{arc(cx,cy,r,a0,a1)}" stroke="#F3F7FC" stroke-opacity="0.09" stroke-width="4.6"/>')
    else:
        out.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" stroke="#F3F7FC" stroke-opacity="0.12" stroke-width="6"/>')
        # three stepped arcs approximate the brightening tail
        n=12
        for k in range(n):
            f0=k/n; f1=(k+1)/n + (0.004 if k<n-1 else 0)
            op=0.22+0.78*((k+1)/n)**1.3
            cap='round' if k==n-1 else 'butt'
            out.append(f'<path d="{arc(cx,cy,r,now*f0,now*f1)}" stroke="#65D9FF" stroke-opacity="{op:.2f}" stroke-width="6" stroke-linecap="{cap}"/>')
    out.append(f'<circle cx="{node[0]:.2f}" cy="{node[1]:.2f}" r="12" fill="url(#sls-glow)"/>')
    out.append(f'<circle cx="{node[0]:.2f}" cy="{node[1]:.2f}" r="{4.6 if segmented else 5.6}" fill="#F3F7FC"/>')
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">\n  '+'\n  '.join(out)+'\n</svg>\n'
if __name__=='__main__':
    # The logo always shows 4 PM: 16 of 24 hours lit.
    open('logo.svg','w').write(mark(16))
    open('favicon.svg','w').write(mark(16, segmented=False))
