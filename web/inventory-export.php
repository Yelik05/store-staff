<?php
/* inventory-export.php — 导出月底盘点单（.xlsx，横版打印版式） */

require_once __DIR__ . '/lib/bootstrap.php';

try {
    $acc = require_login();
    $id = trim((string)(isset($_GET['id']) ? $_GET['id'] : ''));
    if ($id === '') throw new ApiException('缺少盘点单参数');
    $st = db()->prepare('SELECT * FROM inventory_sheets WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $row = $st->fetch();
    if (!$row) throw new ApiException('盘点单不存在');
    $items = json_field($row['items_json'], array());
    $title = (string)$row['title'];
    audit_log('导出盘点单', (string)$acc['name'], $title);

    $filename = $title !== '' ? $title : '门店盘点表';

    if (!class_exists('ZipArchive')) {
        header('Content-Type: text/csv; charset=UTF-8');
        header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($filename . '.csv'));
        echo "\xEF\xBB\xBF";
        $out = fopen('php://output', 'w');
        fputcsv($out, array('序号', '货品名', '规格', '最小单位', '数量（如：x件x包x个）', '首批到期时间', '第二批到期时间'));
        $i = 1;
        foreach ($items as $it) {
            fputcsv($out, array($i++, $it['name'], $it['spec'], $it['unit'], $it['qty'], $it['expiry1'], $it['expiry2']));
        }
        fclose($out);
        exit;
    }

    $tmp = tempnam(sys_get_temp_dir(), 'inv');
    $zip = new ZipArchive();
    if ($zip->open($tmp, ZipArchive::OVERWRITE) !== true) throw new ApiException('生成导出文件失败');

    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        . '<Default Extension="xml" ContentType="application/xml"/>'
        . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        . '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        . '</Types>');
    $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        . '</Relationships>');
    $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        . '<sheets><sheet name="盘点单" sheetId="1" r:id="rId1"/></sheets></workbook>');
    $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        . '</Relationships>');
    $zip->addFromString('xl/styles.xml', inventory_export_styles());
    $zip->addFromString('xl/worksheets/sheet1.xml', inventory_export_sheet($title, $items));
    $zip->close();

    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($filename . '.xlsx'));
    header('Content-Length: ' . filesize($tmp));
    readfile($tmp);
    @unlink($tmp);
    exit;
} catch (Throwable $e) {
    @header('Content-Type: text/plain; charset=UTF-8');
    http_response_code(400);
    echo '导出失败：' . $e->getMessage();
}

function inventory_export_styles()
{
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<fonts count="4">'
        . '<font><sz val="11"/><name val="宋体"/></font>'
        . '<font><b/><sz val="11"/><name val="宋体"/></font>'
        . '<font><b/><sz val="16"/><name val="宋体"/></font>'
        . '<font><sz val="9"/><color rgb="FF666666"/><name val="宋体"/></font>'
        . '</fonts>'
        . '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
        . '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill>'
        . '<fill><patternFill patternType="solid"><fgColor rgb="FFFAFAFA"/><bgColor indexed="64"/></patternFill></fill></fills>'
        . '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
        . '<border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right>'
        . '<top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders>'
        . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        . '<cellXfs count="6">'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        . '<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
        . '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
        . '<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
        . '</cellXfs>'
        . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        . '</styleSheet>';
}

function inventory_x($v)
{
    return htmlspecialchars((string)$v, ENT_QUOTES | ENT_XML1, 'UTF-8');
}

function inventory_cell($ref, $style, $value)
{
    if ($value === '' || $value === null) {
        return '<c r="' . $ref . '" s="' . $style . '"/>';
    }
    return '<c r="' . $ref . '" s="' . $style . '" t="inlineStr"><is><t xml:space="preserve">'
        . inventory_x($value) . '</t></is></c>';
}

function inventory_export_sheet($title, $items)
{
    $colLetters = array('A', 'B', 'C', 'D', 'E', 'F', 'G');
    $rows = array();
    $merges = array('A1:G1');
    $rowNo = 1;

    /* 标题 */
    $cells = array();
    foreach ($colLetters as $i => $c) {
        $cells[] = inventory_cell($c . $rowNo, $i === 0 ? 1 : 1, $i === 0 ? $title : '');
    }
    $rows[] = '<row r="' . $rowNo . '" ht="34" customHeight="1">' . implode('', $cells) . '</row>';
    $rowNo++;

    /* 表头 */
    $headers = array('序号', '货品名', '规格', '最小单位', '数量（如：x件x包x个）', '首批到期时间', '第二批到期时间');
    $cells = array();
    foreach ($headers as $i => $h) $cells[] = inventory_cell($colLetters[$i] . $rowNo, 2, $h);
    $rows[] = '<row r="' . $rowNo . '" ht="30" customHeight="1">' . implode('', $cells) . '</row>';
    $rowNo++;

    $seq = 0;
    $lastCat = null;
    foreach ($items as $it) {
        $cat = isset($it['category']) ? (string)$it['category'] : '';
        if ($cat !== '' && $cat !== $lastCat) {
            $cells = array();
            foreach ($colLetters as $i => $c) $cells[] = inventory_cell($c . $rowNo, 4, $i === 0 ? '【' . $cat . '】' : '');
            $rows[] = '<row r="' . $rowNo . '" ht="23" customHeight="1">' . implode('', $cells) . '</row>';
            $merges[] = 'A' . $rowNo . ':G' . $rowNo;
            $rowNo++;
            $lastCat = $cat;
        }
        $seq++;
        $vals = array($seq, isset($it['name']) ? $it['name'] : '', isset($it['spec']) ? $it['spec'] : '',
            isset($it['unit']) ? $it['unit'] : '', isset($it['qty']) ? $it['qty'] : '',
            isset($it['expiry1']) ? $it['expiry1'] : '', isset($it['expiry2']) ? $it['expiry2'] : '');
        $cells = array();
        foreach ($vals as $i => $v) {
            $style = $i === 0 || $i === 3 || $i === 4 ? 5 : 3;
            $cells[] = inventory_cell($colLetters[$i] . $rowNo, $style, $v);
        }
        $rows[] = '<row r="' . $rowNo . '" ht="23" customHeight="1">' . implode('', $cells) . '</row>';
        $rowNo++;
    }

    $mergeXml = '';
    if ($merges) {
        $mergeXml = '<mergeCells count="' . count($merges) . '">';
        foreach ($merges as $m) $mergeXml .= '<mergeCell ref="' . $m . '"/>';
        $mergeXml .= '</mergeCells>';
    }

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
        . '<dimension ref="A1:G' . max(1, $rowNo - 1) . '"/>'
        . '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        . '<sheetFormatPr defaultRowHeight="23"/>'
        . '<cols>'
        . '<col min="1" max="1" width="8.7" customWidth="1"/>'
        . '<col min="2" max="2" width="31.2" customWidth="1"/>'
        . '<col min="3" max="3" width="35.9" customWidth="1"/>'
        . '<col min="4" max="4" width="8" customWidth="1"/>'
        . '<col min="5" max="5" width="37.9" customWidth="1"/>'
        . '<col min="6" max="7" width="13.3" customWidth="1"/>'
        . '</cols>'
        . '<sheetData>' . implode('', $rows) . '</sheetData>'
        . $mergeXml
        . '<printOptions horizontalCentered="1"/>'
        . '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'
        . '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
        . '</worksheet>';
}
