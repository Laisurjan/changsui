// 角色 SVG：原樣沿用 1.0 原型 changsui.html
export const SKIN=['#f6d7bf','#eec39a','#d39a6a','#9c6a45'];
export const HAIRC=['#2b2220','#5a3a2b','#8a5a3b','#c79a5b','#3b4a6b'];
export const BGS=['#cfe0f5','#f5d9cf','#d6ecd9','#efe3b8','#e3d6f2','#f2cfdc'];
export const SHIRT=['#24407a','#2a9d8f','#b04a3c','#4a4a52'];
export const HAIRS=['短髮','長髮','丸子頭','刺蝟頭','旁分'];
export const ACCS=['無','眼鏡','鴨舌帽','髮帶'];
export const HAIRTOP=[
  'M18.5 31 Q17 14 32 14 Q47 14 45.5 31 Q44 23 38 21 Q32 24 26 21 Q20 23 18.5 31Z',
  'M18 33 Q16 13 32 13 Q48 13 46 33 Q45 22 32 21 Q20 22 18 33Z',
  'M18.5 31 Q17 14 32 14 Q47 14 45.5 31 Q44 23 38 21 Q32 24 26 21 Q20 23 18.5 31Z',
  'M18.5 31 L16 17 L22 19.5 L23 11 L29 16.5 L33 9 L36.5 16.5 L42 11 L42.5 19.5 L48 17 L45.5 31 Q43 22 32 22 Q21 22 18.5 31Z',
  'M18.5 32 Q15 13 34 13.5 Q49 14.5 45.5 31 Q42 19 27 23 Q21 25 18.5 32Z'
];

export function avatar(c, size=40){
  const sk=SKIN[c.skin], hc=HAIRC[c.hc], sh=SHIRT[c.shirt];
  const back = c.hair===1 ? `<path d="M15 30 Q15 12 32 12 Q49 12 49 30 L51 58 L13 58Z" fill="${hc}"/>` : '';
  const bun = c.hair===2 ? `<circle cx="32" cy="12" r="6.5" fill="${hc}"/>` : '';
  const acc = [
    '',
    '<g fill="none" stroke="#2a211d" stroke-width="1.2"><circle cx="27" cy="32" r="4"/><circle cx="37" cy="32" r="4"/><path d="M31 32h2"/></g>',
    `<path d="M18 26 Q18 11 32 11 Q46 11 46 26Z" fill="${sh}"/><path d="M30 25 H52 Q51 28.5 46 28.5 H30Z" fill="${sh}"/>`,
    '<path d="M18.6 25.5 Q32 18 45.4 25.5 L45 28.5 Q32 21.5 19 28.5Z" fill="#d94b4b"/>',
    '<path d="M21 29.5 H43 V33 Q43 36 39 36 H35 Q33 36 32 33 Q31 36 29 36 H25 Q21 36 21 33Z" fill="#1a1a1a"/><path d="M23 51 Q32 58 41 51" stroke="#d4a73a" stroke-width="2.2" fill="none"/>'
  ][c.acc];
  return `<svg class="av" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" style="flex:none"><g clip-path="url(#avclip)">
<rect width="64" height="64" fill="${BGS[c.bg]}"/>${back}
<path d="M10 66 Q12 49 32 49 Q52 49 54 66Z" fill="${sh}"/>
<rect x="28" y="40" width="8" height="10" rx="3" fill="${sk}"/>
<ellipse cx="32" cy="31" rx="13" ry="14" fill="${sk}"/>${bun}
<path d="${HAIRTOP[c.hair]}" fill="${hc}"/>
<circle cx="27" cy="32" r="1.7" fill="#2a211d"/><circle cx="37" cy="32" r="1.7" fill="#2a211d"/>
<ellipse cx="23.5" cy="36" rx="2.4" ry="1.3" fill="#e57f73" opacity=".4"/><ellipse cx="40.5" cy="36" rx="2.4" ry="1.3" fill="#e57f73" opacity=".4"/>
<path d="M29 38.5 Q32 41 35 38.5" stroke="#7a3b2e" stroke-width="1.4" fill="none" stroke-linecap="round"/>${acc}
</g></svg>`;
}
export function suiSVG(mood='calm', w=118){
  const hair='#3d2a26', skin='#f4d6bf', ink='#2a211d';
  const brows = mood==='worry'
    ? '<path d="M50 64 Q57 63 63 59"/><path d="M77 59 Q83 63 90 64"/>'
    : '<path d="M50 62 Q57 58 63 60"/><path d="M77 60 Q83 58 90 62"/>';
  const mouth = mood==='happy'
    ? '<path d="M61 90 Q70 101 79 90 Q70 94 61 90Z" fill="#b0473a"/>'
    : mood==='worry'
    ? '<path d="M62 95 Q66 91.5 70 93.5 Q74 95.5 78 92" fill="none" stroke="#8a3b2e" stroke-width="2" stroke-linecap="round"/>'
    : '<path d="M63 91 Q70 96 77 91" fill="none" stroke="#8a3b2e" stroke-width="2" stroke-linecap="round"/>';
  return `<svg viewBox="0 0 140 160" width="${w}" height="${Math.round(w*160/140)}" role="img" aria-label="引導員溫穗">
<path d="M30 72 Q26 26 70 24 Q114 26 110 72 L113 116 Q101 122 93 110 L47 110 Q39 122 27 116Z" fill="${hair}"/>
<path d="M20 162 Q24 121 70 119 Q116 121 120 162Z" fill="#24407a"/>
<path d="M55 120 L70 141 L85 120 Q70 125 55 120Z" fill="#f4f1ea"/>
<path d="M65 128 L70 136 L75 128 Q70 130 65 128Z" fill="#c9a227"/>
<rect x="62" y="98" width="16" height="25" rx="7" fill="${skin}"/>
<ellipse cx="70" cy="72" rx="30" ry="32" fill="${skin}"/>
<path d="M39 72 Q35 34 70 33 Q105 34 101 72 Q99 55 90 47 Q86 57 73 59 Q77 51 75 44 Q65 57 51 57 Q44 61 39 72Z" fill="${hair}"/>
<path d="M40 64 Q35 88 41 106 L48 105 Q43 88 46 66Z" fill="${hair}"/>
<path d="M100 64 Q105 88 99 106 L92 105 Q97 88 94 66Z" fill="${hair}"/>
<g fill="#d8b23a"><path d="M88 47 L105 31" stroke="#b08d22" stroke-width="1.6" fill="none"/>
<ellipse cx="92" cy="43" rx="2.2" ry="3.8" transform="rotate(45 92 43)"/><ellipse cx="96" cy="39" rx="2.2" ry="3.8" transform="rotate(45 96 39)"/><ellipse cx="100" cy="35.5" rx="2.2" ry="3.8" transform="rotate(45 100 35.5)"/><ellipse cx="103.5" cy="32" rx="2" ry="3.4" transform="rotate(45 103.5 32)"/></g>
<ellipse cx="58" cy="77" rx="3.8" ry="4.8" fill="${ink}"/><circle cx="59.4" cy="75.2" r="1.3" fill="#fff"/>
<ellipse cx="82" cy="77" rx="3.8" ry="4.8" fill="${ink}"/><circle cx="83.4" cy="75.2" r="1.3" fill="#fff"/>
<g fill="none" stroke="#7a5642" stroke-width="1.8"><circle cx="58" cy="77" r="9.5"/><circle cx="82" cy="77" r="9.5"/><path d="M67.5 76 Q70 74 72.5 76"/><path d="M48.5 75 L41 72"/><path d="M91.5 75 L99 72"/></g>
<g fill="none" stroke="${hair}" stroke-width="2.2" stroke-linecap="round">${brows}</g>
<ellipse cx="51" cy="89" rx="5" ry="2.6" fill="#ec9a8f" opacity=".5"/><ellipse cx="89" cy="89" rx="5" ry="2.6" fill="#ec9a8f" opacity=".5"/>
${mouth}
</svg>`;
}
export const AFEI = {skin:2,hair:3,hc:3,acc:4,bg:5,shirt:3};
export const AVCLIP = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><clipPath id="avclip"><circle cx="32" cy="32" r="32"/></clipPath></defs></svg>';

// 引導角色：顧霆琛（總裁，開盤前出場）與沈墨寒（總裁特助，收盤後出場）。圖檔在 img/guide/，由生圖工具繪製。
// mood 沿用舊的五種（calm／happy／excited／worry／think），對應到各自的表情圖。
const GUIDE = {
  ceo: { calm: 'cold', happy: 'smirk', excited: 'smirk', worry: 'angry', think: 'cold' },
  sec: { calm: 'push', happy: 'cold', excited: 'push', worry: 'sigh', think: 'cold' },
};
export const GUIDE_NAME = { ceo: '顧霆琛', sec: '沈墨寒' };
export function guide(who = 'ceo', mood = 'calm', w = 100) {
  const f = `${who}_${(GUIDE[who] || GUIDE.ceo)[mood] || 'cold'}`;
  return `<span class="guide guide-${who}" style="width:${w}px;height:${Math.round(w * 1.2)}px"><img src="img/guide/${f}.webp" alt="${GUIDE_NAME[who] || ''}" width="640" height="960" decoding="async"></span>`;
}
