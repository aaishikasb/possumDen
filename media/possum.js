// One character is one pixel. Spaces are transparent. Each part keeps its position
// in the same 72 × 48 grid so the animal's feet remain grounded between poses.
(() => {
  const width = 72;
  const height = 48;
  const palette = {
    '#': '#202831',
    'd': '#424a52',
    's': '#617078',
    'm': '#8b999a',
    'l': '#b7c0b6',
    'c': '#dedfc9',
    'w': '#fff2d5',
    'r': '#a35f69',
    'p': '#e29191',
    'h': '#ffc3ac',
    'v': '#713f4e',
    'a': '#f6dea2',
    'b': '#bfa672',
    'i': '#6c777a',
  };

  const parts = {
    // A torn note with a folded corner, a crossed-out red mark and a line of ink.
    note: [55, 30, [
      '       ####',
      '    # #wwb#',
      '  ##w#wwabwa#',
      ' #wwwwwbbawaa#',
      ' #wwwwaawwwbb#',
      '#waawwwwwiiwa#',
      '#waawiiwwwrwa#',
      ' #wwwwwwwwrwa#',
      ' #wwiiiiiwwwa#',
      '  #wwwwwwwia#',
      '  #wawiiwwwa#',
      '  #wwwaawwwa#',
      '   ###wbabwa#',
      '      ###bb#',
      '         ##',
    ]],
    holdingPaw: [44, 33, [
      '  ##',
      ' #dd#       ##',
      ' #dsd#    ##pr#',
      ' #dssd####pphp#',
      '  #dsssssdrpr#',
      '   ##dddrrphr#',
      '     #####rr#',
    ]],
    paperFlecks: [65, 29, [
      '    b',
      '   wa',
      '',
      '  a',
      ' w',
    ]],
    tail: [1, 16, [
      '          #',
      '      ####r#####',
      '     rrr#ppppp##',
      '    rpppppp  p##',
      '   rphhr###   #',
      '  rphpr',
      ' #pphr',
      ' #phr#',
      ' #pr#',
      '#ppr#',
      '#ppr#',
      '#ppr#',
      ' #pp#',
      ' #ppp#',
      ' #rpph',
      '  rrpph#',
      '   rrpphr#            p#',
      '    rrrrrpppppppprpppppr',
      '     rrrrrphhhhpprrrrrrr',
      '     ###rrrrrrrrrrrrrrrr',
      '       ###rrrrrrr#######',
      '         ########',
    ]],
    paws: [21, 34, [
      '                            #',
      '   #                  #####dd',
      '  #ddddd##            ##dddd#',
      ' ##dddd###            ##ddd##',
      ' #ddddd##            ##dddd##',
      '##dddd###            ##dddd#',
      '##dddd#              ##ddd##',
      '##ddrrr##            ##drrrrr##',
      ' #rrrprr#             ##rprrpr#',
      ' ##rrrrrp#            ##rrrrrrp#',
      '    ######               #######',
    ]],
    body: [13, 14, [
      '                   #      #',
      '                  ###########    #',
      '             ############sm########',
      '             ######smssssmmlmss####',
      '          ######sssmlccmmmllccmm####',
      '          ###mmmmmmlclllllcclllllsd####',
      '         ###smcccllllllllcllllllllsd####',
      '     #####ssmclllllllllllllllllllllsd###',
      '      ###ssslllllllllllllllllllmmmmsss###',
      '     ###smmlllllllllllllllllllmmmmmmss###',
      '    ##ssmmllllllmllllmlllmmmlmmmmmmmssd###',
      '   ##ssmllmmmlmmlllmmlllmlmmmmmmmmmmmsd###',
      '   ##smllmmmmmmmllmmmlmmlmmmmmmmmmmmsss###',
      '  ##ssmlmmmmmmmmlmmmmmmlmmmmmmmmmmsssssd##',
      '  ##smmmmmmmmmmmmmmmmmmmmmmmmmmsmssssssd#',
      ' ##smmmmmsmmmmmmmmmmmmmmmmmmmmssssssssdd#',
      ' ##ssmmmsmmmsmmmmmmmmmmmmmssmsssssssdddd#',
      ' ##ssmsmmmssmmsmmsmmssmmsssssssssssdddd##',
      '  #sssmsssssmmsmssmssmmssssssssmssddddd##',
      '  #sssssssssmsssssssssssssssssmsssddddd#',
      '###dddsssssmsssssssssssssssssmsdsddddd##',
      ' ###ddssssssssssssssssssssddssddsddddd#',
      '  ##ddddsddddsssdsssddddsdddsdddddddd##',
      '   ##dddddddddsdddsdddddddddddddddddd##',
      '   #######dddddddddddddddddddddd######',
      '    #######d########d######d##########',
      '         #####################   #',
      '          #         #       #',
    ]],
    head: [36, 7, [
      '   #####                #',
      '  ##llll#          #cccc##',
      ' ##l#ddd###        ####d###',
      ' #ldddddd##       ##ddddd##',
      ' ##dddrddd#       ##ddddd##',
      '##ddrpprdd##  ######ddrr##',
      '##ddrrrrrd######lc#####r##',
      '##ddrrrrrd##ccccccccll####',
      ' ##dddrrd##ccccwwwwwccc###',
      ' ##ddddr###cccwwwwwwwwccl#',
      ' #####dmmmccwwwwwwwwwwccc##',
      '  ####m#lcccwwwwwwwwwwccsl#',
      '   ##m#lcccwwwlwwwwwwwcsss##',
      '   ##lllcccwwl###lwwwwwws#l#',
      '   ##lllccwl#ww##lwwwwwws#s##',
      '  ###lllccwl######lwwwwwwssl#',
      '  ##lllcccwl######lwwwwwwwcc#',
      '  ##lllccwwll##s#lwwwwwwwwwc##',
      '   #lllccwwwlll#llwwwwwwwwwwc###',
      '   ##llccccwwwlllwwwwwwwwwwwwcl#',
      '  ###lccccwwwwwwlllllwwwwwwwwrrprr',
      '  ###lclccccccwwwwwwwwmwwwwwwphhhpr',
      ' ###llllcccccccwwwwcccmccwwwwrppppr',
      '   #l##cllccccccccmmccccccccwrpprr#',
      '   ###llllclllccmccclccsssssslrrrr#',
      '  ####l###lllllclllcc######l###r#',
      '      ###l#####l#cc###     #####',
      '     #   #######c',
      '         #     #',
    ]],
    closedEye: [48, 20, [
      '  cll',
      'cccccc',
      ' cccc',
      'l    c',
      ' ccccc',
      '   c',
    ]],
    runningPaws: [11, 33, [
      '         #                       #',
      '        #####               ###dd###',
      '        ##d######            ###dd###',
      '       ##dddddd#              ###ddd###',
      '       #dddddd#                ###ddddd#####',
      '      ddddddd##                 ###dddddddp##',
      '   ##ddddddd##                   #######d#ppp##',
      '#pppppd#####                           ##ppppp',
      ' #ppppp###                               #####',
      ' #######',
    ]],
    runningBody: [13, 15, [
      '                   #      #',
      '                  ###########    #',
      '             ######smssssmmlmss####',
      '          ######sssmlccmmmllccmm####',
      '          ###mmmmmmlclllllcclllllsd####',
      '         ###smcccllllllllcllllllllsd####',
      '      ###ssslllllllllllllllllllmmmmsss###',
      '     ###smmlllllllllllllllllllmmmmmmss###',
      '    ##ssmmllllllmllllmlllmmmlmmmmmmmssd###',
      '   ##ssmllmmmlmmlllmmlllmlmmmmmmmmmmmsd###',
      '  ##ssmlmmmmmmmmlmmmmmmlmmmmmmmmmmsssssd##',
      '  ##smmmmmmmmmmmmmmmmmmmmmmmmmmsmssssssd#',
      ' ##smmmmmsmmmmmmmmmmmmmmmmmmmmssssssssdd#',
      ' ##ssmmmsmmmsmmmmmmmmmmmmmssmsssssssdddd#',
      '  #sssmsssssmmsmssmssmmssssssssmssddddd##',
      '  #sssssssssmsssssssssssssssssmsssddddd#',
      '###dddsssssmsssssssssssssssssmsdsddddd##',
      '  ##ddddsddddsssdsssddddsdddsdddddddd##',
      '   ##dddddddddsdddsdddddddddddddddddd##',
      '   #######dddddddddddddddddddddd######',
      '    #######d########d######d##########',
      '          #         #       #',
    ]],
    ruffledBody: [12, 9, [
      '                      #       #',
      '                #    ###########',
      '                ##  #####ddddddd##   #',
      '               ####d####ddsssssdd##  ##',
      '               ###dsdddddsmmmmmmmmd####',
      '             ####ddsmddssmmmmmmmmmmd####',
      '          ###dddddsmmlmmmmmmmmmmmmmmdd#d##',
      '           ##ddddmmmlmmmmmmmmmmmmmmmmddd##',
      '           ##dmmmmmlmmmmmmmmmmmmmmmmmmsdd#',
      '          ##dmmlmmmmmmmmmmmmmmmmmmmmmmmsd## #',
      '         #ddsmlmmmmmmmmmmmmmmmmmmmmmmmmmdd###',
      '       ##ddsmlmmmmmmmmmmmmmmmmmmmmmmmmmmsd###',
      '      ####smmmmmmmmmmmmmmmmmmmmmmmmmmmmmmsd##',
      '       ##ddmmlmmmmmmmmmmmmmmmmmmmmmmmmmmmsddd',
      '       ##dmmlmmlmmmmmmmmmmmmmmmmmmmmmmmmmmsdd#',
      '      ##dmmlmmlmmmmmmmmmmmmmmmmmmmmmmmmmmssssd##',
      '     ####dlmmlmmmmmmmmmmmmmmmmmmmmmmmmmmsssssd##',
      '      ###smmlmmmmmmmmmmmmmmmmmmmmmmmmmmssssss##',
      '     ###smmmmmmmmmmmmmmmmmmmmmmmmmmssssssssssd#',
      '    ###smmmmmmmmmmmmmmmmmmmmmmmmmmsssssssssddd##',
      '   ###dmmsmmmmmmmmmmmmmmmmmmmmmmmsssssssssssddd##',
      '     #mssmmmsmmmsmmmmmmmmmmmmmmmmssssssssssss###',
      '    ##sssmsssmsssmmmsmmmmmmmmssmsssssssssssddd#',
      '  ###ssmsssssssssmssssmmssmmmsssssssssssssssdd##',
      '  ##smmdssssssssssssssmssssmsssssssssssssddsddd##',
      ' ###mdddsssddssssssssssssssssssssssssssssdddd##',
      ' ###ddddsddddssssssssssssssssssssssssdddsdddd##',
      '###ddddddddddssdddssdddssdddsssddsssdddddddddd#',
      '  ##dddddddddsddddsddddsddddddsddddsddddddddd##',
      '   ###dddddddddddddddddddddddddddddddddd###d###',
      '     ##d######ddddddddddddddddddddddddd######',
      '      ##########d#########d##########d##',
      '              ######    ###############',
      '                #         #          #',
    ]],
    hissingFace: [25, 4, [
      '       #',
      '   ###cc#               #####',
      '  ##ccdd###            ###ccc#',
      ' ##cdddddd#          ###ccdd###',
      ' ##ddpppdd#         ###dddddd##',
      ' #ddrrrrrd##        ##dddrddd#',
      ' #dddrrrrdd##########ddrrrrd##',
      '  #dddrrrdd###llllll#ddrrrdd##',
      '  #ddddllllllllccwccllllrrd##',
      '   ###lllccwwwwwwwwwwwllll###',
      '   ##llcccwwwwwwwwwwwwwccl##',
      '   #lcccwwwwwwwwwwwwwwwwcl##',
      '   #lcclwwwwwwwwwwwwwwwwccl#',
      '  ##lll#llwwwwwwwwwwwwl#lcl#',
      '  #lll#w###lwwwwwwwwl###lcl##',
      '  #lll#######lwwww###w##clll#',
      ' ###lc######llwwwwl#####cll###',
      ' ##llcll####lwwwwwl###llccl##',
      '###ccccwlllllwrrrrllllwccccccc',
      ' #lllcccclwwrphhppprlwwccccl##',
      ' ###lccccccw#rrpprr#wwcwcllll#',
      '####ccccccw###rrrrrv#cccccccc##',
      ' ccclllccc#wwwcvrcwwww#llll# ccc',
      '  ####ccll#wwwwvvvwwww#llll##',
      ' ###cclllc#wwwvvvvwwwv#l###l#',
      '   c ####c##wwvvvvvww#cl##  l',
      '    ####ll##wwvvvvvwv#####',
      '        l###wvvvvvvwv#####',
      '       ######cvvrrrc#l#',
      '       #   ##crppprc###',
      '           ###rrrrr####',
      '            ##rrrrr###',
      '            ####r####',
      '              ######',
      '               #',
    ]],
    playingDead: [1, 18, [
      '                                      #   #',
      '                             #        pp##r#',
      '                   #        #p###    #ppdrrr#',
      '                  #p##     ##pp##    #pppdrd#',
      '                 ##ppdr#   #ppddd#   ##ddddd#',
      '                 #ppprrr#  ##pddd#   ###ddd#',
      '                 ##dpdrdd#  #ddd#      ##dd#  #     #',
      '                 ##ddddd#####ddd#######ddd#######l######',
      '          #       ###ddd#ss##d##sssss##ddd#######lllclll#',
      '     rrr#ppppp##   #ddd##mm#####mmmmm#ddd####llcccccwcccl#',
      '   rphhr###   #    #ddd##llcccccccccc#########llcccwwwwwcl###',
      '  rphpr         ###ddd##cccccccccccccccc###llccccww#www#ccl##',
      ' #phr#          ##s##d##llllcccccccccccccc##llcccwww#w#wwcccl#',
      ' #pr#          ##smm#llllllllccccccllcc###llccccwwwww#wwwwwcl####',
      '#ppr#         ##smlmmmmmlllllclllclllcll##llcc####ww#w#wwwwcc####',
      ' #pp#        ##smmmmmmmmlmmmllllllllllll##llc#######www#wwwwclll#',
      ' #ppp#       ##sssssmmmmmmmmlmmmlllmmllml##l##ddd###wwwwllwssccc##',
      '  rrpph#     ##sssmmmsssmmmmmmmmlmmmmlmml####drrrd##clllwccwwssrhhp#',
      '   rrpphr#   ##sssssssssmssssmmmmmmmmmmmm###drdddd#llcwccwwwwwwcpppp',
      '     rrrrrphh###sssssssssssssmssmmmmmmmmmm##ddddd##llcccccccrrrppppr',
      '       ###rrrr###sssssssssssssssmssssmmsss##llld#l##c##lllllpprrrpr#',
      '         ###########sssssssssssssssssmssssss########    ###rpprr#rr',
      '                 ############s#####ssssssss###### #        rpppr###',
      '                  #    ########################            rpprr',
      '                             #         #                     r',
    ]],
  };

  function paint(context, [left, top, rows], dx = 0, dy = 0) {
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const color = row[x];
        let end = x + 1;
        while (row[end] === color) end++;
        if (color !== ' ') {
          context.fillStyle = palette[color];
          context.fillRect(left + dx + x, top + dy + y, end - x, 1);
        }
        x = end;
      }
    });
  }

  // Pose canvases are rasterized once. The habitat can then scale a single
  // image each frame, even while the possum lunges toward the camera.
  const sprites = new Map();

  function sprite(pose, step) {
    const cacheKey = pose + step;
    if (sprites.has(cacheKey)) return sprites.get(cacheKey);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');

    if (pose === 'dead') {
      paint(context, parts.playingDead);
    } else if (pose === 'eat') {
      paint(context, parts.tail);
      paint(context, parts.paws);
      paint(context, parts.body);
      paint(context, parts.note, step, -step);
      paint(context, parts.holdingPaw, step, step);
      paint(context, parts.head, -6, 1 + step * 3);
      if (step) {
        paint(context, parts.closedEye, -6, 4);
        paint(context, parts.paperFlecks);
      }
    } else if (pose === 'flee') {
      paint(context, parts.tail, step ? 0 : -1, step ? -2 : -1);
      if (step) paint(context, parts.paws, -2, -2);
      else paint(context, parts.runningPaws);
      paint(context, parts.runningBody, 0, -step);
      paint(context, parts.head, 0, 3 - step);
    } else if (pose === 'hiss') {
      paint(context, parts.tail, 3, step);
      paint(context, parts.paws);
      paint(context, parts.ruffledBody, 0, -step);
      paint(context, parts.hissingFace, 0, -step);
    } else {
      const lift = step === 1 ? -1 : 0;
      paint(context, parts.tail);
      paint(context, parts.paws);
      paint(context, parts.body, 0, lift);
      paint(context, parts.head, 0, lift);
      if (step === 2) paint(context, parts.closedEye);
    }
    sprites.set(cacheKey, canvas);
    return canvas;
  }

  function draw(context, pose = 'idle', frame = 0) {
    const tick = Math.max(0, Math.floor(frame));
    let step = 0;
    if (pose === 'idle') step = tick % 23 === 16 ? 2 : Math.floor(tick / 3) % 2;
    if (pose === 'flee' || pose === 'hiss' || pose === 'eat') step = tick % 2;
    context.save();
    context.imageSmoothingEnabled = false;
    context.drawImage(sprite(pose, step), 0, 0);
    context.restore();
  }

  window.PossumArt = Object.freeze({ width, height, draw });
})();
