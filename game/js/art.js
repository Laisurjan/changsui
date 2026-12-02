// 角色 SVG：花商投資教室・時光券商插畫升級版（相容既有參數與造型選項）
export const SKIN = ['#f7dbc4', '#eec39a', '#d39a6a', '#9c6a45'];
export const HAIRC = ['#2b2220', '#5a3a2b', '#8a5a3b', '#c79a5b', '#3b4a6b'];
export const BGS = ['#cfe0f5', '#f5d9cf', '#d6ecd9', '#efe3b8', '#e3d6f2', '#f2cfdc'];
export const SHIRT = ['#24407a', '#2a9d8f', '#b04a3c', '#4a4a52'];
export const HAIRS = ['短髮', '長髮', '丸子頭', '刺蝟頭', '旁分'];
export const ACCS = ['無', '眼鏡', '鴨舌帽', '髮帶'];
export const HAIRTOP = [
  'M18.5 31 Q17 13.5 32 13.5 Q47 13.5 45.5 31 Q44 22.5 38 20.5 Q32 23.5 26 20.5 Q20 22.5 18.5 31Z',
  'M17.5 33 Q15.5 12.5 32 12.5 Q48.5 12.5 46.5 33 Q44.5 21.5 32 20.5 Q19.5 21.5 17.5 33Z',
  'M18.5 31 Q17 13.5 32 13.5 Q47 13.5 45.5 31 Q44 22.5 38 20.5 Q32 23.5 26 20.5 Q20 22.5 18.5 31Z',
  'M18.5 31 L15.5 17 L21.8 19.5 L23 10.5 L29 16.2 L33 8.5 L36.8 16.2 L42.2 10.5 L42.8 19.5 L48.5 17 L45.5 31 Q43 22 32 22 Q21 22 18.5 31Z',
  'M18.5 32 Q15 12.5 34 13 Q49 14 45.5 31 Q42 18.5 27 22.8 Q21 24.8 18.5 32Z'
];

export function avatar(c, size = 40) {
  const sk = SKIN[c?.skin] || SKIN[0];
  const hc = HAIRC[c?.hc] || HAIRC[0];
  const sh = SHIRT[c?.shirt] || SHIRT[0];
  const bg = BGS[c?.bg] || BGS[0];
  const hairIdx = HAIRTOP[c?.hair] ? c.hair : 0;
  const back = hairIdx === 1 ? `<path d="M14.5 30 Q14.5 11.5 32 11.5 Q49.5 11.5 49.5 30 L51.5 58 L12.5 58Z" fill="${hc}"/>` : '';
  const bun = hairIdx === 2 ? `<circle cx="32" cy="11.5" r="6.8" fill="${hc}"/><path d="M27.5 15 Q32 17 36.5 15" stroke="#d8b23a" stroke-width="1.6" fill="none" stroke-linecap="round"/>` : '';
  const acc = [
    '',
    // 復古圓框眼鏡（帶鏡片微反光）
    '<g><circle cx="26.8" cy="32" r="4.3" fill="#ffffff" fill-opacity=".22" stroke="#2d231d" stroke-width="1.4"/><circle cx="37.2" cy="32" r="4.3" fill="#ffffff" fill-opacity=".22" stroke="#2d231d" stroke-width="1.4"/><path d="M31.1 31.8 Q32 30.8 32.9 31.8" fill="none" stroke="#2d231d" stroke-width="1.4"/><path d="M24.6 30.2 L26.2 29.2 M35 30.2 L36.6 29.2" stroke="#fff" stroke-width=".9" stroke-linecap="round" opacity=".8"/></g>',
    // 鴨舌帽
    `<g><path d="M17.5 26 Q18 10.5 32 10.5 Q46 10.5 46.5 26Z" fill="${sh}"/><path d="M29 24.8 H52.5 Q51.5 28.6 46 28.6 H29Z" fill="${sh}"/><path d="M18 25.5 Q32 22.8 46 25.5" stroke="#ffffff" stroke-opacity=".35" stroke-width="1.2" fill="none"/><circle cx="32" cy="10.8" r="1.8" fill="#d8b23a"/></g>`,
    // 運動髮帶
    '<g><path d="M18.4 25.2 Q32 17.5 45.6 25.2 L45 28.6 Q32 21.2 19 28.6Z" fill="#cf3d32"/><path d="M19 26.8 Q32 19.6 45 26.8" stroke="#f7e2a0" stroke-width="1" fill="none" opacity=".85"/></g>',
    // 阿飛墨鏡＋金鍊（AFEI 專用）
    '<g><path d="M20.5 29.2 H43.5 V33.2 Q43.5 36.2 39 36.2 H35 Q33 36.2 32 33 Q31 36.2 29 36.2 H25 Q20.5 36.2 20.5 33.2Z" fill="#181a1f"/><path d="M23 31 L27 34.5 M35 31 L39 34.5" stroke="#fff" stroke-width="1" opacity=".35"/><path d="M22.5 51.5 Q32 58.8 41.5 51.5" stroke="#e2b643" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="32" cy="55.5" r="2" fill="#e2b643"/></g>'
  ][c?.acc] || '';

  return `<svg class="av" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" style="flex:none"><g clip-path="url(#avclip)">
<rect width="64" height="64" fill="${bg}"/>
<circle cx="32" cy="24" r="28" fill="#ffffff" opacity=".24"/>
${back}
<path d="M9 66 Q11.5 48.5 32 48.5 Q52.5 48.5 55 66Z" fill="${sh}"/>
<path d="M25 49 L32 57.5 L39 49 Q32 51.8 25 49Z" fill="#f7f4ec"/>
<path d="M30.5 54 L32 58.5 L33.5 54Z" fill="#c9962b"/>
<rect x="27.8" y="40" width="8.4" height="10.5" rx="3.4" fill="${sk}"/>
<path d="M28 44 Q32 46.8 36 44 L36 46.5 Q32 48.5 28 46.5Z" fill="#000" opacity=".1"/>
<circle cx="19" cy="33" r="3" fill="${sk}"/><circle cx="45" cy="33" r="3" fill="${sk}"/>
<ellipse cx="32" cy="31.2" rx="13.2" ry="14.2" fill="${sk}"/>
${bun}
<path d="${HAIRTOP[hairIdx]}" fill="${hc}"/>
<path d="M23 19.5 Q32 15.5 41 19.5" stroke="#ffffff" stroke-opacity=".18" stroke-width="1.8" fill="none" stroke-linecap="round"/>
<path d="M24.2 27.6 Q26.8 26.2 29.2 27.2 M34.8 27.2 Q37.2 26.2 39.8 27.6" stroke="${hc}" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".85"/>
<circle cx="26.8" cy="32" r="2" fill="#231b18"/><circle cx="27.5" cy="31.2" r=".7" fill="#fff"/>
<circle cx="37.2" cy="32" r="2" fill="#231b18"/><circle cx="37.9" cy="31.2" r=".7" fill="#fff"/>
<ellipse cx="22.8" cy="36.2" rx="2.7" ry="1.4" fill="#e57b70" opacity=".42"/><ellipse cx="41.2" cy="36.2" rx="2.7" ry="1.4" fill="#e57b70" opacity=".42"/>
<path d="M28.8 38.6 Q32 41.4 35.2 38.6" stroke="#7a3b2e" stroke-width="1.5" fill="none" stroke-linecap="round"/>
${acc}
</g><circle cx="32" cy="32" r="31" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="2"/></svg>`;
}

export function suiSVG(mood = 'calm', w = 118) {
  const hair = '#3a2621', hairHi = '#5c3f36', skin = '#f6d8c0', skinSh = '#e5bc9c', ink = '#231a17';
  const brows = mood === 'worry'
    ? '<path d="M49 64.5 Q56 63.5 63 59"/><path d="M77 59 Q84 63.5 91 64.5"/>'
    : mood === 'excited'
    ? '<path d="M49 59.5 Q56.5 54.5 63.5 57.5"/><path d="M76.5 57.5 Q83.5 54.5 91 59.5"/>'
    : mood === 'think'
    ? '<path d="M49 62.5 Q56.5 60 63.5 61"/><path d="M76.5 59 Q83.5 55.5 91 59.5"/>'
    : '<path d="M49 61.5 Q56.5 57.5 63.5 59.5"/><path d="M76.5 59.5 Q83.5 57.5 91 61.5"/>';

  const eyes = mood === 'excited'
    ? `<path d="M52 77 Q58 70 64 77" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>
       <path d="M76 77 Q82 70 88 77" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>`
    : `<g>
         <ellipse cx="58" cy="77" rx="4.2" ry="5.1" fill="${ink}"/>
         <ellipse cx="58" cy="79.3" rx="2.4" ry="1.8" fill="#6b442a" opacity=".75"/>
         <circle cx="59.6" cy="74.8" r="1.6" fill="#fff"/>
         <circle cx="56.4" cy="78.8" r=".8" fill="#fff" opacity=".8"/>
         <path d="M52.5 73.5 Q58 70.5 63 73.5" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>
         <ellipse cx="82" cy="77" rx="4.2" ry="5.1" fill="${ink}"/>
         <ellipse cx="82" cy="79.3" rx="2.4" ry="1.8" fill="#6b442a" opacity=".75"/>
         <circle cx="83.6" cy="74.8" r="1.6" fill="#fff"/>
         <circle cx="80.4" cy="78.8" r=".8" fill="#fff" opacity=".8"/>
         <path d="M77 73.5 Q82 70.5 87.5 73.5" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>
       </g>`;

  const mouth = mood === 'happy' || mood === 'excited'
    ? '<path d="M60.5 90 Q70 102.5 79.5 90 Q70 93.8 60.5 90Z" fill="#b8463a"/><path d="M64 95.2 Q70 98.5 76 95.2" fill="#e5877e" opacity=".7"/>'
    : mood === 'worry'
    ? '<path d="M62 95.5 Q66 91.5 70 93.8 Q74 96 78 92.2" fill="none" stroke="#8a3b2e" stroke-width="2.2" stroke-linecap="round"/>'
    : mood === 'think'
    ? '<path d="M65 92.5 Q70 93.5 75.5 91.5" fill="none" stroke="#8a3b2e" stroke-width="2.1" stroke-linecap="round"/>'
    : '<path d="M62.5 90.8 Q70 96.8 77.5 90.8" fill="none" stroke="#8a3b2e" stroke-width="2.2" stroke-linecap="round"/>';

  const fx = mood === 'worry'
    ? '<path d="M103 55 Q107 62 103 66 Q99 62 103 55Z" fill="#7dc6ee" stroke="#3c8db8" stroke-width="1"/>'
    : (mood === 'happy' || mood === 'excited')
    ? `<g fill="#e4b73b">
         <path d="M25 43 L27.2 48.8 L33 51 L27.2 53.2 L25 59 L22.8 53.2 L17 51 L22.8 48.8Z"/>
         <path d="M115 24 L116.5 28 L120.5 29.5 L116.5 31 L115 35 L113.5 31 L109.5 29.5 L113.5 28Z" opacity=".9"/>
       </g>`
    : '';

  return `<svg class="sui-svg mood-${mood}" viewBox="0 0 140 160" width="${w}" height="${Math.round(w * 160 / 140)}" role="img" aria-label="引導員溫穗">
<!-- 背景光暈 -->
<circle cx="70" cy="84" r="56" fill="#d8b23a" opacity=".09"/>
<!-- 後髮 -->
<path d="M28 73 Q24 23 70 21 Q116 23 112 73 L116 118 Q103 125 94 112 L46 112 Q37 125 24 118Z" fill="${hair}"/>
<!-- 券商西裝外套 -->
<path d="M18 162 Q23 119 70 117 Q117 119 122 162Z" fill="#1e3869"/>
<path d="M44 120 L62 158 L52 162 L36 126Z" fill="#162b52"/>
<path d="M96 120 L78 158 L88 162 L104 126Z" fill="#162b52"/>
<!-- 襯衫領口與金紅領結 -->
<path d="M53 118 L70 145 L87 118 Q70 124 53 118Z" fill="#faf7f0"/>
<path d="M55 119 L65 133 L58 136 L49 122Z" fill="#ede7da"/>
<path d="M85 119 L75 133 L82 136 L91 122Z" fill="#ede7da"/>
<path d="M64 129 L70 137 L76 129 L70 131.5Z" fill="#c23d2b"/>
<path d="M66.5 135 L70 147 L73.5 135Z" fill="#c23d2b"/>
<path d="M68 138 L72 141" stroke="#e4b73b" stroke-width="1.3"/>
<!-- 外套金色「商」胸章 -->
<rect x="89" y="138" width="13" height="13" rx="2.5" fill="#faf7f0" stroke="#c23d2b" stroke-width="1.4" transform="rotate(-6 95.5 144.5)"/>
<text x="95.5" y="148" text-anchor="middle" font-size="8.5" font-weight="800" fill="#c23d2b" transform="rotate(-6 95.5 144.5)">商</text>
<!-- 頸部與下巴陰影 -->
<rect x="61.5" y="98" width="17" height="25" rx="7.5" fill="${skin}"/>
<path d="M62 104 Q70 110 78 104 L78 109 Q70 114 62 109Z" fill="${skinSh}" opacity=".8"/>
<!-- 耳朵與臉型 -->
<ellipse cx="40" cy="78" rx="4.5" ry="6.5" fill="${skin}"/>
<ellipse cx="100" cy="78" rx="4.5" ry="6.5" fill="${skin}"/>
<ellipse cx="70" cy="72" rx="30.5" ry="32.5" fill="${skin}"/>
<!-- 前髮與高光 -->
<path d="M38 72 Q34 32 70 31 Q106 32 102 72 Q99 54 90 46 Q86 57 73 59 Q77 50 75 43 Q65 56 51 57 Q44 61 38 72Z" fill="${hair}"/>
<path d="M47 46 Q70 36 93 46" fill="none" stroke="${hairHi}" stroke-width="3.2" stroke-linecap="round" opacity=".65"/>
<path d="M39 64 Q34 89 41 108 L48 106 Q43 88 46 66Z" fill="${hair}"/>
<path d="M101 64 Q106 89 99 108 L92 106 Q97 88 94 66Z" fill="${hair}"/>
<!-- 招牌金麥穗髮夾 -->
<g fill="#e0b83e">
  <path d="M87 48 L107 28" stroke="#b0861c" stroke-width="1.9" fill="none" stroke-linecap="round"/>
  <ellipse cx="91.5" cy="43.5" rx="2.4" ry="4.2" transform="rotate(45 91.5 43.5)"/>
  <ellipse cx="96" cy="39" rx="2.4" ry="4.2" transform="rotate(45 96 39)"/>
  <ellipse cx="100.5" cy="34.5" rx="2.4" ry="4.2" transform="rotate(45 100.5 34.5)"/>
  <ellipse cx="104.5" cy="30.5" rx="2.1" ry="3.7" transform="rotate(45 104.5 30.5)"/>
  <ellipse cx="94" cy="46.5" rx="1.9" ry="3.2" transform="rotate(-15 94 46.5)" fill="#f4d46c"/>
  <ellipse cx="98.5" cy="42" rx="1.9" ry="3.2" transform="rotate(-15 98.5 42)" fill="#f4d46c"/>
</g>
<!-- 眼睛 -->
${eyes}
<!-- 復古古銅眼鏡（帶微反光） -->
<g>
  <circle cx="58" cy="77" r="10.2" fill="#d8eeff" fill-opacity=".16" stroke="#855a3b" stroke-width="2"/>
  <circle cx="82" cy="77" r="10.2" fill="#d8eeff" fill-opacity=".16" stroke="#855a3b" stroke-width="2"/>
  <path d="M52 72.5 L55.5 70.2 M76 72.5 L79.5 70.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".75"/>
  <path d="M68.2 76 Q70 74 71.8 76" fill="none" stroke="#855a3b" stroke-width="2"/>
  <path d="M47.8 75 L40 72 M92.2 75 L100 72" stroke="#855a3b" stroke-width="1.9" stroke-linecap="round"/>
</g>
<!-- 眉毛 -->
<g fill="none" stroke="${hair}" stroke-width="2.3" stroke-linecap="round">${brows}</g>
<!-- 腮紅與小鼻影 -->
<path d="M69.2 83.5 Q70 85 71 84" fill="none" stroke="#c99575" stroke-width="1.3" stroke-linecap="round"/>
<ellipse cx="50" cy="89" rx="5.5" ry="2.8" fill="#ec9388" opacity=".48"/>
<ellipse cx="90" cy="89" rx="5.5" ry="2.8" fill="#ec9388" opacity=".48"/>
<!-- 嘴巴 -->
${mouth}
<!-- 情緒裝飾 -->
${fx}
</svg>`;
}

export const AFEI = { skin: 2, hair: 3, hc: 3, acc: 4, bg: 5, shirt: 3 };
export const AVCLIP = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><clipPath id="avclip"><circle cx="32" cy="32" r="32"/></clipPath></defs></svg>';
