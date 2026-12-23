//! A chart on a slide, to and from PowerPoint. Slides keeps one as its kind and its numbers (`slides-format.ts`):
//!
//! ```text
//! { "type": "column", "labels": ["Q1", "Q2"], "series": [{ "name": "Sales", "values": [12, null] }] }
//! ```
//!
//! PowerPoint keeps one as a chart part with the numbers it last drew, and a workbook inside the file that Edit Data
//! opens. Both are written; the numbers are read from the part, so a chart whose workbook is elsewhere still comes in.
use quick_xml::events::Event as XmlEvent;
use quick_xml::reader::Reader;
use serde_json::{json, Value};

use crate::docx::{attr, esc, local};
use crate::formula::cell_name;
use crate::xlsx::{entity, is_date_code, serial_text, values_to_xlsx, Sheet};

/// What a Slides chart holds at most (slides-format.ts `readChart`).
const MAX_LABELS: usize = 60;
const MAX_SERIES: usize = 8;
const MAX_WORDS: usize = 80;

const SHEET: &str = "Sheet1";

/// How a chart is drawn: its marks' colours in order, its words' and lines' colour, its words' font, and the size of
/// its legend's words in points (the axes' are a little smaller), as Slides draws it.
pub struct ChartLook<'a> {
    pub colours: &'a [String],
    pub ink: &'a str,
    pub font: &'a str,
    pub pt: f64,
}

struct Series {
    name: String,
    values: Vec<Option<f64>>,
}

/// A chart as PowerPoint's chart part (its workbook the relationship `rId1`), and that workbook. Nothing when it has
/// no numbers.
pub fn chart_parts(chart: &Value, look: &ChartLook) -> Option<(String, Vec<u8>)> {
    let labels: Vec<String> = chart.get("labels")?.as_array()?.iter().take(MAX_LABELS).map(|l| l.as_str().unwrap_or_default().to_owned()).collect();
    let series: Vec<Series> = chart
        .get("series")?
        .as_array()?
        .iter()
        .take(MAX_SERIES)
        .map(|s| {
            let values = s.get("values").and_then(Value::as_array);
            Series { name: s.get("name").and_then(Value::as_str).unwrap_or_default().to_owned(), values: (0..labels.len()).map(|i| values.and_then(|v| v.get(i)).and_then(Value::as_f64)).collect() }
        })
        .collect();
    if labels.is_empty() || series.is_empty() {
        return None;
    }
    let kind = chart.get("type").and_then(Value::as_str).unwrap_or("column");
    let mut cells = vec![std::iter::once(String::new()).chain(series.iter().map(|s| s.name.clone())).collect::<Vec<_>>()];
    for (i, label) in labels.iter().enumerate() {
        cells.push(std::iter::once(label.clone()).chain(series.iter().map(|s| s.values[i].map(|v| v.to_string()).unwrap_or_default())).collect());
    }
    let book = values_to_xlsx(&[Sheet { name: SHEET.into(), cells: cells.clone(), values: cells, ..Sheet::default() }], "").ok()?;
    Some((chart_xml(kind, &labels, &series, look), book))
}

/// `$B$2` for row 1, column 1.
fn fixed(r: usize, c: usize) -> String {
    let name = cell_name(r, c);
    let split = name.find(|ch: char| ch.is_ascii_digit()).unwrap_or(name.len());
    format!("${}${}", &name[..split], &name[split..])
}

fn solid(colour: &str) -> String {
    format!("<a:solidFill><a:srgbClr val=\"{colour}\"/></a:solidFill>")
}

fn chart_xml(kind: &str, labels: &[String], series: &[Series], look: &ChartLook) -> String {
    let colour = |i: usize| look.colours.get(i % look.colours.len().max(1)).map_or("2A78D6", String::as_str);
    let last = labels.len();
    let points: String = labels.iter().enumerate().map(|(i, l)| format!("<c:pt idx=\"{i}\"><c:v>{}</c:v></c:pt>", esc(l))).collect();
    let cat = format!("<c:cat><c:strRef><c:f>{SHEET}!{}:{}</c:f><c:strCache><c:ptCount val=\"{last}\"/>{points}</c:strCache></c:strRef></c:cat>", fixed(1, 0), fixed(last, 0));
    let mut all = String::new();
    for (i, s) in series.iter().enumerate() {
        let c = i + 1;
        let fill = solid(colour(i));
        // As Slides draws each kind: bars in one colour a series, lines with a dot at each point, a slice a colour.
        let (marks, end) = match kind {
            "line" => (
                format!("<c:spPr><a:ln w=\"30480\" cap=\"rnd\">{fill}<a:round/></a:ln></c:spPr><c:marker><c:symbol val=\"circle\"/><c:size val=\"6\"/><c:spPr>{fill}<a:ln><a:noFill/></a:ln></c:spPr></c:marker>"),
                "<c:smooth val=\"0\"/>",
            ),
            "pie" => ((0..last).map(|p| format!("<c:dPt><c:idx val=\"{p}\"/><c:bubble3D val=\"0\"/><c:spPr>{}</c:spPr></c:dPt>", solid(colour(p)))).collect(), ""),
            _ => (format!("<c:spPr>{fill}</c:spPr><c:invertIfNegative val=\"0\"/>"), ""),
        };
        let numbers: String = s.values.iter().enumerate().filter_map(|(p, v)| v.map(|v| format!("<c:pt idx=\"{p}\"><c:v>{v}</c:v></c:pt>"))).collect();
        all.push_str(&format!(
            "<c:ser><c:idx val=\"{i}\"/><c:order val=\"{i}\"/><c:tx><c:strRef><c:f>{SHEET}!{}</c:f><c:strCache><c:ptCount val=\"1\"/><c:pt idx=\"0\"><c:v>{}</c:v></c:pt></c:strCache></c:strRef></c:tx>{marks}{cat}<c:val><c:numRef><c:f>{SHEET}!{}:{}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val=\"{last}\"/>{numbers}</c:numCache></c:numRef></c:val>{end}</c:ser>",
            fixed(0, c),
            esc(&s.name),
            fixed(1, c),
            fixed(last, c)
        ));
    }
    let words = |pt: f64| {
        format!(
            "<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz=\"{}\">{}<a:latin typeface=\"{}\"/></a:defRPr></a:pPr><a:endParaRPr lang=\"en-US\"/></a:p></c:txPr>",
            (pt * 100.0).round() as i64,
            solid(look.ink),
            esc(look.font)
        )
    };
    let axes = "<c:axId val=\"1\"/><c:axId val=\"2\"/>";
    let plot = match kind {
        "line" => format!("<c:lineChart><c:grouping val=\"standard\"/><c:varyColors val=\"0\"/>{all}<c:marker val=\"1\"/>{axes}</c:lineChart>"),
        "pie" => format!("<c:pieChart><c:varyColors val=\"1\"/>{all}<c:firstSliceAng val=\"0\"/></c:pieChart>"),
        // The bars of one label fill 70% of its place, however many they are.
        _ => format!("<c:barChart><c:barDir val=\"col\"/><c:grouping val=\"clustered\"/><c:varyColors val=\"0\"/>{all}<c:gapWidth val=\"{}\"/>{axes}</c:barChart>", (300 * series.len() / 7).min(500)),
    };
    let faint = format!("<c:spPr><a:ln w=\"11430\"><a:solidFill><a:srgbClr val=\"{}\"><a:alpha val=\"15000\"/></a:srgbClr></a:solidFill></a:ln></c:spPr>", look.ink);
    let bare = "<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>";
    let axis_words = words(look.pt * 0.85);
    let scales = if kind == "pie" {
        String::new()
    } else {
        format!(
            "<c:catAx><c:axId val=\"1\"/><c:scaling><c:orientation val=\"minMax\"/></c:scaling><c:delete val=\"0\"/><c:axPos val=\"b\"/><c:numFmt formatCode=\"General\" sourceLinked=\"0\"/><c:majorTickMark val=\"none\"/><c:minorTickMark val=\"none\"/><c:tickLblPos val=\"low\"/>{bare}{axis_words}<c:crossAx val=\"2\"/><c:crosses val=\"autoZero\"/></c:catAx><c:valAx><c:axId val=\"2\"/><c:scaling><c:orientation val=\"minMax\"/></c:scaling><c:delete val=\"0\"/><c:axPos val=\"l\"/><c:majorGridlines>{faint}</c:majorGridlines><c:numFmt formatCode=\"General\" sourceLinked=\"0\"/><c:majorTickMark val=\"none\"/><c:minorTickMark val=\"none\"/><c:tickLblPos val=\"nextTo\"/>{bare}{axis_words}<c:crossAx val=\"1\"/><c:crosses val=\"autoZero\"/></c:valAx>"
        )
    };
    let legend = if kind == "pie" || series.len() > 1 { "<c:legend><c:legendPos val=\"b\"/><c:overlay val=\"0\"/></c:legend>" } else { "" };
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><c:chartSpace xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><c:roundedCorners val=\"0\"/><c:chart><c:autoTitleDeleted val=\"1\"/><c:plotArea><c:layout/>{plot}{scales}</c:plotArea>{legend}<c:plotVisOnly val=\"1\"/><c:dispBlanksAs val=\"gap\"/></c:chart><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>{}<c:externalData r:id=\"rId1\"><c:autoUpdate val=\"0\"/></c:externalData></c:chartSpace>",
        words(look.pt)
    )
}

/// A list of points as a chart part keeps them, by their number, and how its numbers are shown.
#[derive(Default)]
struct Points {
    count: usize,
    at: Vec<(usize, String)>,
    code: String,
    /// Labels on more than one level: only the first level (the one nearest the axis) is read.
    levels: usize,
}

impl Points {
    fn len(&self) -> usize {
        self.at.iter().map(|(i, _)| i + 1).max().unwrap_or(0).max(self.count)
    }
    fn get(&self, i: usize) -> Option<&str> {
        self.at.iter().find(|(at, _)| *at == i).map(|(_, v)| v.trim())
    }
    /// A label: a date when the numbers are shown as dates.
    fn label(&self, i: usize) -> String {
        let raw = self.get(i).unwrap_or_default();
        match raw.parse::<f64>() {
            Ok(serial) if (1.0..3_000_000.0).contains(&serial) && is_date_code(&self.code) => serial_text(serial),
            _ => raw.to_owned(),
        }
    }
}

/// PowerPoint's chart part as a Slides chart, and its title when it says one. Columns and bars come in as columns
/// (stacked ones side by side), lines and areas as lines, pies and rings as a pie. Nothing for the kinds that are no
/// labels with numbers (scatter, bubble, radar, stock, surface).
pub fn read_chart(xml: &[u8]) -> Option<(Value, String)> {
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut kind: Option<&'static str> = None;
    let (mut axis, mut title_depth) = (0usize, 0usize);
    // Which list of the series is being read, the point's number in it, and whether its words are.
    let (mut slot, mut point, mut in_v, mut in_t, mut in_code) = ("", None::<usize>, false, false, false);
    let mut in_ser = false;
    let mut title = String::new();
    // Each series: its name, its labels, its values.
    let mut all: Vec<[Points; 3]> = Vec::new();
    let which = |slot: &str| match slot { "tx" => 0, "cat" => 1, _ => 2 };
    loop {
        let event = reader.read_event_into(&mut buf);
        if let Ok(XmlEvent::Start(e) | XmlEvent::Empty(e)) = &event {
            let now = all.last_mut().filter(|_| in_ser && !slot.is_empty()).map(|s| &mut s[which(slot)]);
            match (local(e.name()).as_str(), now) {
                ("ptCount", Some(p)) => p.count = attr(e, "val").and_then(|v| v.parse().ok()).unwrap_or(0).min(10_000),
                ("pt", _) => point = attr(e, "idx").and_then(|v| v.parse().ok()).filter(|i| *i < 10_000),
                ("lvl", Some(p)) => p.levels += 1,
                _ => {}
            }
        }
        match event {
            Ok(XmlEvent::Start(e)) => match local(e.name()).as_str() {
                "barChart" | "bar3DChart" => { kind.get_or_insert("column"); }
                "lineChart" | "line3DChart" | "areaChart" | "area3DChart" => { kind.get_or_insert("line"); }
                "pieChart" | "pie3DChart" | "doughnutChart" | "ofPieChart" => { kind.get_or_insert("pie"); }
                "scatterChart" | "bubbleChart" | "radarChart" | "stockChart" | "surfaceChart" | "surface3DChart" => return None,
                "catAx" | "valAx" | "dateAx" | "serAx" => axis += 1,
                "title" if axis == 0 => title_depth += 1,
                "ser" => {
                    in_ser = true;
                    all.push(Default::default());
                }
                // A label on a point has words of its own, which are not the series'.
                "dLbls" | "trendline" | "errBars" => { reader.read_to_end_into(e.name(), &mut Vec::new()).ok()?; }
                "tx" if in_ser => slot = "tx",
                "cat" if in_ser => slot = "cat",
                "val" if in_ser => slot = "val",
                "formatCode" => in_code = true,
                "v" => {
                    in_v = true;
                    // A name typed into the chart itself is no numbered point.
                    let at = if slot == "tx" { Some(0) } else { point };
                    if let (Some(at), Some(p)) = (at, all.last_mut().filter(|_| in_ser && !slot.is_empty()).map(|s| &mut s[which(slot)])) {
                        if p.levels <= 1 {
                            p.at.push((at, String::new()));
                        } else {
                            in_v = false;
                        }
                    } else {
                        in_v = false;
                    }
                }
                "t" if title_depth > 0 => in_t = true,
                _ => {}
            },
            Ok(XmlEvent::End(e)) => match local(e.name()).as_str() {
                "catAx" | "valAx" | "dateAx" | "serAx" => axis = axis.saturating_sub(1),
                "title" if axis == 0 => title_depth = title_depth.saturating_sub(1),
                "ser" => in_ser = false,
                "tx" | "cat" | "val" => slot = "",
                "pt" => point = None,
                "v" => in_v = false,
                "t" => in_t = false,
                "formatCode" => in_code = false,
                "p" if title_depth > 0 && !title.is_empty() && !title.ends_with(' ') => title.push(' '),
                _ => {}
            },
            Ok(ref now @ (XmlEvent::Text(_) | XmlEvent::GeneralRef(_))) if in_v || in_t || in_code => {
                let text = match now { XmlEvent::Text(t) => t.decode().map(|c| c.into_owned()).unwrap_or_default(), XmlEvent::GeneralRef(r) => entity(r), _ => String::new() };
                if in_t {
                    title.push_str(&text);
                } else if let Some(p) = all.last_mut().filter(|_| in_ser && !slot.is_empty()).map(|s| &mut s[which(slot)]) {
                    if in_code {
                        p.code.push_str(&text);
                    } else if let Some((_, v)) = p.at.last_mut() {
                        v.push_str(&text);
                    }
                }
            }
            Ok(XmlEvent::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    let kind = kind?;
    all.retain(|s| s[2].len() > 0);
    let count = all.iter().map(|s| s[2].len()).max()?.min(MAX_LABELS);
    let short = |s: &str| s.trim().chars().take(MAX_WORDS).collect::<String>();
    // Every series is over the same labels: the first that names them does; without any they are numbered.
    let named = all.iter().map(|s| &s[1]).find(|c| c.len() > 0);
    let labels: Vec<String> = (0..count).map(|i| named.map_or_else(|| (i + 1).to_string(), |c| short(&c.label(i)))).collect();
    let series: Vec<Value> = all
        .iter()
        .take(MAX_SERIES)
        .enumerate()
        .map(|(n, [name, _, values])| {
            let name = Some(short(name.get(0).unwrap_or_default())).filter(|s| !s.is_empty()).unwrap_or_else(|| format!("Series {}", n + 1));
            json!({ "name": name, "values": (0..count).map(|i| values.get(i).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite())).collect::<Vec<_>>() })
        })
        .collect();
    Some((json!({ "type": kind, "labels": labels, "series": series }), title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn look(colours: &[String]) -> ChartLook<'_> {
        ChartLook { colours, ink: "1D1A2E", font: "Arial", pt: 13.2 }
    }

    #[test]
    fn a_chart_goes_out_with_its_workbook_and_comes_back_the_same() {
        let colours = ["2A78D6".to_owned(), "EB6834".to_owned()];
        for kind in ["column", "line", "pie"] {
            let chart = json!({ "type": kind, "labels": ["Q1", "R&D <new>", "=1+1"], "series": [{ "name": "Sales & more", "values": [12.5, null, -3.0] }, { "name": "Cost", "values": [1.0, 2.0, 1_250_000.0] }] });
            let (xml, book) = chart_parts(&chart, &look(&colours)).expect("written");
            assert_eq!(read_chart(xml.as_bytes()).expect("read"), (chart, String::new()), "{kind}");
            // Edit Data opens the numbers; a label that starts with = stays words.
            let opened = crate::xlsx::xlsx_to_sheets(&book).expect("a workbook");
            assert_eq!(opened.sheets[0].0, SHEET);
            assert_eq!(opened.sheets[0].1[1][..2], ["Q1".to_owned(), "12.5".to_owned()]);
        }
        assert!(chart_parts(&json!({ "type": "column", "labels": [], "series": [] }), &look(&colours)).is_none());
    }

    #[test]
    fn charts_from_powerpoint_keep_their_title_dates_and_gaps() {
        let xml = r#"<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Visits </a:t></a:r><a:r><a:t>&amp; stays</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:areaChart><c:ser><c:tx><c:v>Guests</c:v></c:tx>
            <c:dLbls><c:dLbl><c:idx val="0"/><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>Not a name</c:v></c:pt></c:strCache></c:strRef></c:tx></c:dLbl></c:dLbls>
            <c:cat><c:numRef><c:numCache><c:formatCode>d\-mmm\-yy</c:formatCode><c:ptCount val="3"/><c:pt idx="0"><c:v>45658</c:v></c:pt><c:pt idx="1"><c:v>45689</c:v></c:pt><c:pt idx="2"><c:v>45717</c:v></c:pt></c:numCache></c:numRef></c:cat>
            <c:val><c:numRef><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="3"/><c:pt idx="0"><c:v>4</c:v></c:pt><c:pt idx="2"><c:v>#N/A</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:areaChart>
            <c:valAx><c:title><c:tx><c:rich><a:p><a:r><a:t>People</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>"#;
        let (chart, title) = read_chart(xml.as_bytes()).expect("read");
        assert_eq!(title, "Visits & stays");
        assert_eq!(chart, json!({ "type": "line", "labels": ["2025-01-01", "2025-02-01", "2025-03-01"], "series": [{ "name": "Guests", "values": [4.0, null, null] }] }));
    }

    #[test]
    fn labels_on_two_levels_give_the_nearest_and_a_scatter_is_left() {
        let level = |words: [&str; 2]| format!("<c:lvl><c:pt idx=\"0\"><c:v>{}</c:v></c:pt><c:pt idx=\"1\"><c:v>{}</c:v></c:pt></c:lvl>", words[0], words[1]);
        let xml = format!("<c:chartSpace><c:barChart><c:ser><c:cat><c:multiLvlStrRef><c:multiLvlStrCache><c:ptCount val=\"2\"/>{}{}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat><c:val><c:numLit><c:pt idx=\"0\"><c:v>1</c:v></c:pt><c:pt idx=\"1\"><c:v>2E3</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:chartSpace>", level(["Q1", "Q2"]), level(["2025", "2025"]));
        assert_eq!(read_chart(xml.as_bytes()).expect("read").0, json!({ "type": "column", "labels": ["Q1", "Q2"], "series": [{ "name": "Series 1", "values": [1.0, 2000.0] }] }));
        assert!(read_chart(b"<c:chartSpace><c:scatterChart><c:ser/></c:scatterChart></c:chartSpace>").is_none());
    }
}
