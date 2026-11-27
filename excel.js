// 차량운행일지 엑셀 만들기: 사용자가 준 양식(template.xlsx)의 시트를 차량마다 복사해 값만 채운다.
// 서식·병합·인쇄 설정은 건드리지 않도록 시트 XML에서 해당 칸의 값만 바꾼다.
// 관리자 화면(브라우저)과 dev 테스트(Node)에서 같이 쓴다.
(function (root) {
  const FIRST_ROW = 6;   // 양식의 1번 줄
  const ROWS = 28;       // 한 장에 들어가는 운행 수
  const SAFETY_CELLS = [['extinguisher', 'D36'], ['baton', 'F36'], ['pouch', 'H36'], ['umbrella', 'I36'], ['hammer', 'L36']];

  const won = n => (n === '' || n == null ? '' : Number(n).toLocaleString('ko-KR'));
  const md = d => Number(String(d).slice(5, 7)) + '/' + Number(String(d).slice(8, 10));

  /** 주유·수리·기타 → 양식의 '주유 및 기타 내역'(내용·금액)과 비고 칸 */
  function expenseCells(t) {
    const items = [], amounts = [];
    if (t.fuelAmount !== '' || t.fuelLiters !== '' || t.receipt) {
      items.push('주유' + (t.fuelLiters !== '' ? ' ' + t.fuelLiters + 'L' : ''));
      amounts.push(won(t.fuelAmount));
    }
    if (t.repairDesc || t.repairAmount !== '') { items.push('수리' + (t.repairDesc ? '(' + t.repairDesc + ')' : '')); amounts.push(won(t.repairAmount)); }
    if (t.etcDesc && t.etcAmount !== '') { items.push(t.etcDesc); amounts.push(won(t.etcAmount)); }
    const note = [
      t.kind === '렌트' && t.rentPlate ? t.rentPlate + '/렌트' : '',
      t.rent === 'Y' ? '개인렌트' : '',
      t.etcDesc && t.etcAmount === '' ? t.etcDesc : '',
      t.note,
    ].filter(Boolean).join(' ');
    return { items: items.join(', '), amounts: amounts.filter(Boolean).join(' / '), note };
  }

  /** 운행 1건 → 양식 한 줄(열 문자 → 값) */
  function rowValues(t) {
    const ex = expenseCells(t);
    const repair = t.kind === '수리';
    const num = v => (v === '' || v == null ? '' : Number(v));
    return {
      B: repair && t.rangeFrom ? md(t.rangeFrom) + '~' + md(t.date) : md(t.date),
      C: num(t.prevKm), D: num(t.distance), E: num(t.endKm),
      F: repair ? '' : t.depart, G: repair ? '' : t.arrive,
      H: t.purpose,
      I: t.driver,
      K: [t.directors, t.passengers].filter(Boolean).join(', '),
      L: ex.items, M: ex.amounts, O: ex.note,
    };
  }

  const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const colNum = c => c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

  function cellXml(ref, styleAttr, v) {
    if (v === '' || v == null) return '<c r="' + ref + '"' + styleAttr + '/>';
    if (typeof v === 'number') return '<c r="' + ref + '"' + styleAttr + '><v>' + v + '</v></c>';
    return '<c r="' + ref + '"' + styleAttr + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
  }

  /**
   * 시트 XML에서 한 칸의 값만 바꾼다(스타일 번호는 그대로). 칸이 없으면 그 행에 열 순서대로 넣는다.
   * styleMap이 있으면 그 칸의 스타일을 줄바꿈 스타일로 바꾼다.
   */
  function setCell(xml, ref, v, styleMap) {
    const re = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>[\\s\\S]*?</c>)');
    const m = re.exec(xml);
    if (m) {
      const s = / s="(\d+)"/.exec(m[1]);
      const style = s ? ' s="' + (styleMap && styleMap[s[1]] !== undefined ? styleMap[s[1]] : s[1]) + '"' : '';
      return xml.slice(0, m.index) + cellXml(ref, style, v) + xml.slice(m.index + m[0].length);
    }
    const col = ref.replace(/\d+/, ''), row = ref.replace(/[A-Z]+/, '');
    const rm = new RegExp('(<row r="' + row + '"[^>]*>)([\\s\\S]*?)(</row>)').exec(xml);
    if (!rm) throw new Error('양식에 ' + row + '행이 없습니다.');
    const cells = rm[2].match(/<c r="[A-Z]+\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
    const at = cells.findIndex(c => colNum(/r="([A-Z]+)/.exec(c)[1]) > colNum(col));
    const add = cellXml(ref, '', v);
    const body = at < 0 ? rm[2] + add : cells.slice(0, at).join('') + add + cells.slice(at).join('');
    return xml.slice(0, rm.index) + rm[1] + body + rm[3] + xml.slice(rm.index + rm[0].length);
  }

  // 양식에서 칸이 좁아 글이 길면 잘리는 열: 이 열들만 두 줄로 줄바꿈되게 한다
  const WRAP_COLS = ['H', 'I', 'K', 'L', 'M', 'O'];

  /**
   * styles.xml의 셀 스타일 중 indexes를 복제해 줄바꿈(wrapText)을 켠 스타일을 뒤에 붙인다.
   * 원래 스타일은 그대로 두므로 양식의 다른 칸은 바뀌지 않는다. 반환: { xml, map: {원래번호: 새번호} }
   */
  function addWrapStyles(stylesXml, indexes) {
    const m = /<cellXfs count="(\d+)"[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
    if (!m) return { xml: stylesXml, map: {} };
    const xfs = m[2].match(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g) || [];
    const map = {};
    const added = [];
    indexes.forEach(i => {
      const xf = xfs[Number(i)];
      if (!xf || map[i] !== undefined) return;
      let clone;
      if (/<alignment\b/.test(xf)) {
        clone = xf.replace(/<alignment\b([^>]*?)(\/?)>/, (all, attrs, slash) =>
          '<alignment' + attrs.replace(/ wrapText="\d"/, '') + ' wrapText="1"' + slash + '>');
      } else if (/\/>$/.test(xf)) {
        clone = xf.replace(/\/>$/, '><alignment horizontal="center" vertical="center" wrapText="1"/></xf>');
      } else {
        clone = xf.replace(/>/, '><alignment horizontal="center" vertical="center" wrapText="1"/>');
      }
      clone = clone.replace(/ applyAlignment="\d"/, '').replace(/^<xf\b/, '<xf applyAlignment="1"');
      map[i] = xfs.length + added.length;
      added.push(clone);
    });
    const count = xfs.length + added.length;
    const xml = stylesXml.slice(0, m.index) + '<cellXfs count="' + count + '">' + m[2] + added.join('') + '</cellXfs>' + stylesXml.slice(m.index + m[0].length);
    return { xml, map };
  }

  /** 시트 한 장 채우기 */
  function fillSheet(xml, month, vehicleNo, trips, safety, wrapMap) {
    xml = setCell(xml, 'A1', month.slice(0, 4) + '년 차량운행일지( ' + Number(month.slice(5)) + '월)');
    xml = setCell(xml, 'A2', '차량번호 : ' + vehicleNo);
    trips.slice(0, ROWS).forEach((t, i) => {
      const vals = rowValues(t);
      Object.keys(vals).forEach(c => { xml = setCell(xml, c + (FIRST_ROW + i), vals[c], WRAP_COLS.indexOf(c) >= 0 ? wrapMap : null); });
    });
    if (safety) SAFETY_CELLS.forEach(([k, ref]) => { if (safety[k]) xml = setCell(xml, ref, safety[k]); });
    return xml;
  }

  const sortTrips = list => list.slice().sort((a, b) => {
    const ka = a.date + ' ' + (a.depart || '00:00') + ' ' + a.createdAt, kb = b.date + ' ' + (b.depart || '00:00') + ' ' + b.createdAt;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  /**
   * data = { month: '2026-11', vehicles: [{ no, trips: [...], safety: {...}|null }] }
   * 반환: xlsx 파일 내용(Uint8Array)
   */
  async function build(templateBytes, data, JSZip) {
    const zip = await JSZip.loadAsync(templateBytes);
    const base = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const baseRels = zip.file('xl/worksheets/_rels/sheet1.xml.rels') ? await zip.file('xl/worksheets/_rels/sheet1.xml.rels').async('string') : null;
    const printer = zip.file('xl/printerSettings/printerSettings1.bin') ? await zip.file('xl/printerSettings/printerSettings1.bin').async('uint8array') : null;

    // 차량마다 시트 한 장(28줄 넘으면 이어서 한 장 더)
    const sheets = [];
    data.vehicles.forEach(v => {
      const trips = sortTrips(v.trips);
      const pages = Math.max(1, Math.ceil(trips.length / ROWS));
      for (let i = 0; i < pages; i++) {
        sheets.push({ name: String(v.no) + (pages > 1 ? ' (' + (i + 1) + ')' : ''), vehicle: String(v.no), trips: trips.slice(i * ROWS, (i + 1) * ROWS), safety: v.safety });
      }
    });

    // 데이터 칸(6~33행)의 좁은 열에 쓰인 스타일 번호를 모아 줄바꿈 스타일을 만든다
    const used = {};
    for (let r = FIRST_ROW; r < FIRST_ROW + ROWS; r++) {
      WRAP_COLS.forEach(c => {
        const m = new RegExp('<c r="' + c + r + '"[^>]*? s="(\\d+)"').exec(base);
        if (m) used[m[1]] = true;
      });
    }
    const styles = await zip.file('xl/styles.xml').async('string');
    const wrap = addWrapStyles(styles, Object.keys(used));
    zip.file('xl/styles.xml', wrap.xml);

    zip.remove('xl/worksheets/sheet1.xml');
    if (baseRels) zip.remove('xl/worksheets/_rels/sheet1.xml.rels');
    if (printer) zip.remove('xl/printerSettings/printerSettings1.bin');
    sheets.forEach((sh, i) => {
      const n = i + 1;
      let xml = fillSheet(base, data.month, sh.vehicle, sh.trips, sh.safety, wrap.map);
      if (i > 0) xml = xml.replace(/ tabSelected="1"/, '');
      zip.file('xl/worksheets/sheet' + n + '.xml', xml);
      if (baseRels) zip.file('xl/worksheets/_rels/sheet' + n + '.xml.rels', baseRels.replace('printerSettings1.bin', 'printerSettings' + n + '.bin'));
      if (printer) zip.file('xl/printerSettings/printerSettings' + n + '.bin', printer);
    });

    // workbook.xml: 시트 목록과 시트별 인쇄 영역
    const quote = name => "'" + name.replace(/'/g, "''") + "'";
    let wb = await zip.file('xl/workbook.xml').async('string');
    const printArea = (/<definedName name="_xlnm\.Print_Area"[^>]*>[^!]*!([^<]+)<\/definedName>/.exec(wb) || [, '$A$1:$P$39'])[1];
    wb = wb.replace(/<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/, '');
    wb = wb.replace(/<sheets>[\s\S]*?<\/sheets>/, '<sheets>' + sheets.map((sh, i) =>
      '<sheet name="' + xmlEsc(sh.name) + '" sheetId="' + (i + 1) + '" r:id="rIdS' + (i + 1) + '"/>').join('') + '</sheets>');
    const names = '<definedNames>' + sheets.map((sh, i) =>
      '<definedName name="_xlnm.Print_Area" localSheetId="' + i + '">' + xmlEsc(quote(sh.name)) + '!' + printArea + '</definedName>').join('') + '</definedNames>';
    wb = /<definedNames>[\s\S]*?<\/definedNames>/.test(wb) ? wb.replace(/<definedNames>[\s\S]*?<\/definedNames>/, names) : wb.replace('</sheets>', '</sheets>' + names);
    zip.file('xl/workbook.xml', wb);

    let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    rels = rels.replace(/<Relationship [^>]*Target="worksheets\/sheet1\.xml"\/>/, '');
    rels = rels.replace('</Relationships>', sheets.map((sh, i) =>
      '<Relationship Id="rIdS' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>');
    zip.file('xl/_rels/workbook.xml.rels', rels);

    let ct = await zip.file('[Content_Types].xml').async('string');
    ct = ct.replace(/<Override PartName="\/xl\/worksheets\/sheet1\.xml"[^>]*\/>/, '');
    ct = ct.replace('</Types>', sheets.map((sh, i) =>
      '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>');
    zip.file('[Content_Types].xml', ct);

    // docProps/app.xml의 시트 이름 목록도 맞춘다(엑셀이 복구 메시지를 띄우지 않게)
    if (zip.file('docProps/app.xml')) {
      let app = await zip.file('docProps/app.xml').async('string');
      app = app.replace(/<HeadingPairs>[\s\S]*?<\/HeadingPairs>/,
        '<HeadingPairs><vt:vector size="4" baseType="variant"><vt:variant><vt:lpstr>워크시트</vt:lpstr></vt:variant><vt:variant><vt:i4>' + sheets.length +
        '</vt:i4></vt:variant><vt:variant><vt:lpstr>이름 지정된 범위</vt:lpstr></vt:variant><vt:variant><vt:i4>' + sheets.length + '</vt:i4></vt:variant></vt:vector></HeadingPairs>');
      app = app.replace(/<TitlesOfParts>[\s\S]*?<\/TitlesOfParts>/,
        '<TitlesOfParts><vt:vector size="' + sheets.length * 2 + '" baseType="lpstr">' +
        sheets.map(sh => '<vt:lpstr>' + xmlEsc(sh.name) + '</vt:lpstr>').join('') +
        sheets.map(sh => '<vt:lpstr>' + xmlEsc(quote(sh.name)) + '!Print_Area</vt:lpstr>').join('') + '</vt:vector></TitlesOfParts>');
      zip.file('docProps/app.xml', app);
    }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  const api = { build, expenseCells, rowValues, setCell, ROWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VLExcel = api;
})(this);
