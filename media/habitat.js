// All coordinates are woodland pixels. A separate canvas keeps diagonal edges stepped
// when VS Code resizes the view to a fractional multiple of the drawing size.
(() => {
  const colors = {
    sky: '#28494d', cloud: '#315456', haze: '#496a68',
    star: '#a6b5a0', moon: '#ecdfaf', moonEdge: '#b5baa0',
    distant: '#3c6261', distantShade: '#355858', highTree: '#315552',
    middle: '#254942', middleLight: '#2e524b', near: '#1a3932',
    needle: '#224238', shade: '#142e29', bark: '#283c30',
    meadow: '#344c38', moss: '#41573e', earth: '#2b4233',
    grass: '#526549', reed: '#708066', dark: '#102822'
  };

  function draw(ctx, width, height) {
    if (!(width > 0 && height > 0)) return;
    const h = 150;
    const w = Math.max(1, Math.round(width * h / height));
    const canvas = ctx.canvas.ownerDocument.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const paint = canvas.getContext('2d');

    function rect(x, y, weight, depth, color) {
      paint.fillStyle = color;
      paint.fillRect(Math.round(x), Math.round(y), Math.round(weight), Math.round(depth));
    }

    // Scan each silhouette in whole pixel rows, including the changing width of the ridges.
    function poly(points, color) {
      const top = Math.max(0, Math.floor(Math.min(...points.map(p => p[1]))));
      const bottom = Math.min(h, Math.ceil(Math.max(...points.map(p => p[1]))));
      paint.fillStyle = color;
      for (let y = top; y < bottom; y++) {
        const crossings = [];
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [x1, y1] = points[j];
          const [x2, y2] = points[i];
          const scan = y + 0.5;
          if ((y1 <= scan && y2 > scan) || (y2 <= scan && y1 > scan)) {
            crossings.push(x1 + (scan - y1) * (x2 - x1) / (y2 - y1));
          }
        }
        crossings.sort((a, b) => a - b);
        for (let i = 0; i + 1 < crossings.length; i += 2) {
          const x = Math.round(crossings[i]);
          paint.fillRect(x, y, Math.round(crossings[i + 1]) - x, 1);
        }
      }
    }

    // A few deliberately uneven shelves give each fir its drooping branch tips.
    const branches = [
      [[0, 0], [-2, 9], [-1, 9], [-5, 16], [-3, 16], [-7, 22], [-5, 22],
        [-9, 28], [-5, 27], [-11, 34], [-7, 34], [-12, 40], [-8, 39],
        [-5, 40], [0, 38], [4, 40], [6, 39], [12, 41], [8, 36],
        [11, 36], [6, 29], [9, 30], [4, 23], [7, 24], [3, 17],
        [5, 18], [2, 12], [3, 12]],
      [[0, 0], [-1, 7], [-3, 12], [-2, 12], [-6, 19], [-3, 18],
        [-7, 24], [-4, 23], [-9, 30], [-5, 29], [-11, 36], [-7, 35],
        [-13, 41], [-7, 40], [-5, 41], [-1, 38], [2, 39], [7, 39],
        [11, 40], [8, 35], [12, 36], [6, 28], [9, 29], [5, 23],
        [7, 24], [3, 17], [5, 18], [2, 11], [3, 12]]
    ];
    function fir(x, foot, size, weight, fill, variant = 0, lit) {
      const sx = weight / 24;
      const sy = size / 45;
      const y = foot - size;
      const flip = variant & 2 ? -1 : 1;
      const p = (a, b) => [x + a * sx * flip, y + b * sy];
      rect(x - sx, y + 36 * sy, Math.max(1, 2 * sx), 9 * sy, fill);
      poly(branches[variant & 1].map(([a, b]) => p(a, b)), fill);
      if (lit && size > 38) {
        for (const tuft of [
          [[0, 8], [-3, 14], [-1, 13]], [[-1, 18], [-5, 21], [-2, 20]],
          [[-2, 24], [-7, 28], [-4, 27]], [[-2, 30], [-9, 34], [-5, 33]],
          [[-3, 35], [-8, 38], [-5, 37]]
        ]) poly(tuft.map(([a, b]) => p(a, b)), lit);
      }
    }

    rect(0, 0, w, h, colors.sky);
    const stars = [[.06, 14], [.12, 35], [.19, 9], [.23, 27], [.31, 17],
      [.35, 31], [.42, 8], [.48, 24], [.54, 15], [.59, 32], [.65, 7],
      [.71, 38], [.79, 11], [.84, 29], [.91, 17], [.965, 35]];
    for (const [i, [x, y]] of stars.entries()) {
      rect(w * x, y, 1, 1, i % 3 ? colors.haze : colors.star);
    }
    for (const [x, y] of [[w * .30, 11], [w * .60, 23]]) {
      rect(x, y - 1, 1, 3, colors.star);
      rect(x - 1, y, 3, 1, colors.star);
    }
    // The stepped crescent has its own silhouette, so it also works against stratus.
    const crescent = [
      '      +###', '    +#####', '   ######', '  ######', '  #####', ' ######',
      ' #####', ' #####', ' #####', ' ######', ' +######', '  #######',
      '   ########   #', '    +#########', '      +######', '        +++'
    ];
    const moonX = Math.round(w * .735) - 7;
    crescent.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] !== ' ') rect(moonX + x, 13 + y, 1, 1, row[x] === '+' ? colors.moonEdge : colors.moon);
      }
    });

    function wisp(x, y, size) {
      rect(x + 5, y - 1, size * .42, 1, colors.cloud);
      rect(x, y, size, 1, colors.cloud);
      rect(x + size * .52, y + 1, size * .67, 1, colors.cloud);
    }
    wisp(w * .08, 37, Math.min(w * .15, 44));
    wisp(w * .46, 34, Math.min(w * .09, 35));
    wisp(w * .76, 42, Math.min(w * .15, 59));

    function ridge(profile, fill) {
      poly([...profile.map(([x, y]) => [x * w, y]), [w, h], [0, h]], fill);
    }
    ridge([[0, 51], [.08, 50], [.18, 58], [.27, 59], [.38, 51], [.43, 48],
      [.48, 44], [.51, 42], [.56, 47], [.62, 49], [.72, 55], [.79, 52],
      [.82, 53], [.91, 45], [1, 42]], colors.haze);
    ridge([[0, 63], [.07, 56], [.13, 48], [.165, 46], [.19, 42], [.23, 47],
      [.27, 48], [.34, 55], [.40, 58], [.46, 62], [.51, 61], [.58, 67],
      [.65, 65], [.70, 61], [.76, 57], [.80, 58], [.91, 51], [1, 62]], colors.distant);
    poly([[w * .19, 42], [w * .23, 47], [w * .27, 48], [w * .34, 55], [w * .40, 58],
      [w * .37, 60], [w * .29, 56], [w * .26, 52], [w * .22, 49], [w * .23, 50]], colors.distantShade);

    // The far bank descends towards the clearing, opening the middle of the view.
    function bank(t) { return 77 - 12 * Math.abs(2 * t - 1) + 3 * Math.sin(t * 10); }
    const bankTop = Array.from({length: 36}, (_, i) => [i / 35, bank(i / 35)]);
    const tall = [9, 15, 12, 17, 10, 11, 15, 8, 13, 10, 16, 11, 9];
    for (let x = -4, i = 0; x < w + 8; i++, x += [4, 5, 7, 4, 6, 8, 5][i % 7]) {
      const peak = tall[i % tall.length];
      fir(x, bank(x / w) + 4, peak, peak * .44, colors.highTree, i);
    }
    ridge(bankTop, colors.highTree);
    const nearTop = [[0, 71], [.13, 71], [.20, 78], [.32, 80], [.42, 86], [.58, 88],
      [.68, 84], [.79, 77], [.86, 75], [1, 72]];
    for (let x = -2, i = 0; x < w + 10; i++, x += [10, 7, 12, 11, 8, 14][i % 6]) {
      const edge = Math.abs(2 * x / w - 1);
      const size = tall[(i + 4) % tall.length] * 1.25 + 11 * edge;
      fir(x, 89 - edge * 15, size, size * .45, colors.middle, i);
    }
    ridge(nearTop, colors.middle);
    // Stands of taller spruce deepen the two sides without closing the clearing.
    const groves = [[-.012, 74, 31], [.045, 59, 23], [.083, 75, 26],
      [.145, 43, 19], [.19, 56, 21], [.224, 34, 14], [.268, 23, 12],
      [.313, 30, 12], [.371, 20, 9], [.64, 24, 11], [.69, 34, 13],
      [.76, 40, 19], [.808, 56, 20], [.866, 45, 20],
      [.925, 73, 24], [.964, 64, 28], [1.025, 78, 35]];
    groves.forEach(([x, size, weight], i) => {
      fir(w * x, 99 - Math.abs(x - .5) * 7, size, weight,
        i % 3 === 1 ? colors.middleLight : colors.near, i, colors.needle);
    });

    ridge([[0, 92], [.10, 90], [.22, 94], [.32, 96], [.48, 98], [.63, 95],
      [.70, 96], [.79, 91], [.90, 92], [1, 88]], colors.needle);
    ridge([[0, 101], [.08, 98], [.20, 99], [.32, 102], [.49, 102],
      [.62, 100], [.73, 102], [.83, 98], [.92, 97], [1, 97]], colors.earth);
    ridge([[0, 106], [.13, 103], [.26, 107], [.41, 104], [.53, 107],
      [.68, 103], [.80, 105], [.90, 101], [1, 102]], colors.meadow);
    const turf = [
      [.01, 111, 18], [.17, 109, 12], [.32, 111, 13], [.50, 106, 21],
      [.61, 109, 8], [.72, 114, 13], [.87, 108, 15], [.95, 116, 18],
      [.05, 125, 24], [.23, 123, 15], [.36, 125, 9], [.56, 125, 16],
      [.66, 119, 11], [.77, 130, 21], [.32, 137, 16], [.52, 134, 11]
    ];
    turf.forEach(([x, y, size], i) => {
      rect(w * x, y, size, 1, i % 3 ? colors.moss : colors.earth);
      rect(w * x - 3, y + 1, size * .53, 1, i % 3 ? colors.moss : colors.earth);
    });

    function grass(x, y, size, color) {
      const shape = [[-6, -3], [-3, -2], [-4, -5], [-1, -2], [0, -7],
        [1, -2], [5, -5], [3, -1], [7, -2], [4, 0], [-2, 0]];
      poly(shape.map(([a, b]) => [x + a * size, y + b * size]), color);
    }
    const tufts = [[.05, 110, .9], [.10, 99, .7], [.18, 111, .67], [.24, 106, .50],
      [.29, 118, .44], [.43, 101, .62], [.55, 104, .5], [.69, 111, .55],
      [.73, 102, .5], [.84, 107, .73], [.89, 117, .8], [.95, 103, .7]];
    tufts.forEach(([x, y, size], i) => grass(w * x, y, size, i % 3 ? colors.moss : colors.grass));

    function rock(x, y, size) {
      const face = (points, color) => poly(points.map(([a, b]) => [x + a * size, y + b * size]), color);
      face([[-6, -1], [-5, -4], [-2, -6], [2, -6], [5, -4], [7, -1], [4, 0], [-4, 0]], '#536052');
      face([[-2, -5], [2, -6], [5, -4], [7, -1], [0, -1], [1, -3]], '#3b4b40');
      rect(x - size * 3, y - size * 5, Math.max(1, size * 3), 1, '#6c7660');
    }
    rock(w * .25, 114, .65);
    rock(w * .83, 115, 1.15);
    rock(w * .86, 116, .5);

    // The dark banks in the nearest plane frame a grass clearing for the animal.
    ridge([[0, 124], [.075, 128], [.12, 126], [.17, 134], [.27, 136],
      [.33, 142], [.44, 143], [.51, 146], [.57, 144], [.65, 144], [.72, 139],
      [.79, 138], [.84, 131], [.91, 132], [1, 123]], colors.earth);
    ridge([[0, 132], [.08, 131], [.14, 137], [.23, 140], [.28, 143],
      [.38, 146], [.47, 151], [.60, 151], [.69, 146], [.75, 145], [.85, 137],
      [.92, 136], [1, 128]], colors.shade);
    for (const [x, y, size] of [[.015, 137, 2], [.07, 135, 1.25], [.16, 140, 1.2],
      [.22, 145, .85], [.34, 149, 1], [.76, 146, 1.1], [.81, 142, .85],
      [.89, 139, 1.6], [.98, 132, 1.9]]) grass(x * w, y, size, colors.shade);

    function mushroom(x, y, size) {
      const px = (a, b, c, d, color) => rect(x + a * size, y + b * size,
        Math.max(1, c * size), Math.max(1, d * size), color);
      px(0, -4, 2, 4, '#ada483');
      px(-3, -6, 7, 2, '#975f4d');
      px(-2, -7, 5, 1, '#b8795c');
      px(-1, -8, 3, 1, '#bd8765');
      px(-1, -7, 1, 1, '#dbbc8c');
      px(2, -6, 1, 1, '#d9b788');
    }
    mushroom(w * .13, 134, 1);
    mushroom(w * .13 + 6, 135, .64);

    // A pair of cropped veteran trees; the lower boughs hang outside the central stage.
    function framingTree(edge, mirror, scale) {
      const p = (a, b) => [edge + a * scale * mirror, b];
      const wood = (points, color) => poly(points.map(([a, b]) => p(a, b)), color);
      wood([[-10, 0], [9, 0], [9, 28], [7, 52], [8, 72], [6, 91],
        [9, 112], [12, 123], [19, 128], [7, 126], [0, 130], [-13, 128]], colors.dark);
      wood([[6, 26], [7, 32], [5, 59], [6, 72], [4, 80], [4, 56]], colors.bark);
      wood([[6, 92], [7, 109], [10, 122], [6, 117], [4, 101]], colors.bark);
      wood([[2, 39], [13, 31], [21, 30], [32, 23], [22, 32], [14, 34],
        [6, 43]], colors.dark);
      wood([[4, 65], [14, 58], [19, 52], [17, 57], [17, 58], [23, 55],
        [19, 59], [13, 60], [5, 68]], colors.dark);
      wood([[-3, 0], [41, 0], [34, 4], [39, 4], [31, 9], [35, 8],
        [29, 15], [27, 12], [22, 17], [23, 13], [17, 18], [16, 15],
        [12, 21], [10, 18], [3, 25], [-4, 26]], colors.dark);
      wood([[6, 26], [16, 23], [21, 23], [26, 19], [27, 20], [33, 16],
        [30, 22], [33, 21], [25, 27], [24, 25], [18, 30], [17, 28],
        [12, 32], [12, 30], [4, 34]], colors.dark);
    }
    const edgeScale = Math.min(1.2, w / 256);
    framingTree(-1, 1, edgeScale * 1.05);
    framingTree(w + 3, -1, edgeScale * .75);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, 0, 0, width, height);
    ctx.restore();
  }

  window.PossumHabitat = { draw };
})();
