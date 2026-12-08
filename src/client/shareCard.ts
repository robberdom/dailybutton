// Draws the shareable result card straight onto a canvas (no screenshot library).
type CardInput = {
  kind: 'cashed' | 'busted';
  multiplier: number;
  score: number;
  roast: string;
  date: string;
  name: string;
  beat: number | null;
};

const W = 1080;
const H = 1350;
const INK = '#0d0b1c';
const PAPER = '#f6f5ff';
const FONT = 'Archivo, system-ui, sans-serif';

const wrap = (ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] => {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = word;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
};

export const makeShareCard = async (c: CardInput): Promise<Blob> => {
  await document.fonts.load(`900 100px ${FONT}`);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  const win = c.kind === 'cashed';
  const field = win ? '#4ef08a' : '#d10000';
  const on = win ? INK : PAPER;

  ctx.fillStyle = field;
  ctx.fillRect(0, 0, W, H);

  // Rays (win) or hazard stripes (bust).
  ctx.save();
  ctx.globalAlpha = 0.18;
  if (win) {
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2, 560);
      ctx.arc(W / 2, 560, 1600, (i * Math.PI) / 12, (i * Math.PI) / 12 + Math.PI / 24);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 36;
    for (let x = -H; x < W + H; x += 72) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + H, H);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.textBaseline = 'alphabetic';

  // Header row: wordmark left, player right
  ctx.fillStyle = on;
  ctx.font = `900 44px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('DAILY BUTTON', 64, 110);
  ctx.textAlign = 'right';
  let nameText = `u/${c.name}`;
  while (ctx.measureText(nameText).width > 520 && nameText.length > 6) {
    nameText = `${nameText.slice(0, -2)}…`;
  }
  ctx.fillText(nameText, W - 64, 110);
  ctx.textAlign = 'center';

  // Roast sticker
  ctx.font = `900 56px ${FONT}`;
  const lines = wrap(ctx, c.roast, 780);
  const boxH = lines.length * 66 + 56;
  ctx.save();
  ctx.translate(W / 2, 270);
  ctx.rotate(-0.035);
  ctx.fillStyle = on;
  ctx.beginPath();
  ctx.roundRect(-440, -boxH / 2, 880, boxH, 28);
  ctx.fill();
  ctx.fillStyle = field;
  lines.forEach((l, i) => ctx.fillText(l, 0, -boxH / 2 + 28 + 52 + i * 66));
  ctx.restore();

  // Big number / word
  ctx.fillStyle = on;
  const big = win ? `${c.multiplier.toFixed(2)}X` : 'BUSTED';
  ctx.font = `900 ${win ? 330 : 214}px ${FONT}`;
  ctx.fillText(big, W / 2, 760);

  ctx.font = `900 64px ${FONT}`;
  ctx.fillText(`Score ${c.score}`, W / 2, 870);

  if (c.beat !== null) {
    ctx.font = `900 150px ${FONT}`;
    ctx.fillText(`${c.beat}%`, W / 2, 1050);
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText("of today's players beaten", W / 2, 1110);
  }

  ctx.font = `800 38px ${FONT}`;
  ctx.fillText(`${c.date}   /   r/dailybutton   /   one try a day`, W / 2, 1270);

  return await new Promise<Blob>((resolve, reject) => {
    cv.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/png');
  });
};
