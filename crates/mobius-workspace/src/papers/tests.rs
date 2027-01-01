use super::*;

const BIB: &str = r#"
@article{whit04, title={Lithium Batteries and Cathode Materials}, author={Whittingham, M. Stanley}, journal={Chemical Reviews}, volume={104}, number={10}, pages={4271--4302}, year={2004}, doi={10.1021/cr020731c}}
@article{Goodenough2013, title={The Li-Ion Rechargeable Battery: A Perspective}, author={Goodenough, John B. and Park, Kyu-Sung}, journal={Journal of the American Chemical Society}, volume={135}, number={4}, pages={1167-1176}, year=2013, month=jan, doi={10.1021/ja3091438}}
@inproceedings{vaswani, title={Attention is All you Need}, author={Vaswani, Ashish and Shazeer, Noam and Parmar, Niki}, booktitle={Advances in Neural Information Processing Systems}, year={2017}, url={https://example.org/attention}}
"#;

/// What the Citation Style Language project's server would send, played with styles of our own: its styles are not ours to
/// keep here.
fn fetched(path: &str) -> Res<String> {
    Ok(match path {
        "styles/ieee.csl" => include_str!("testdata/numbers.csl"),
        "styles/nature.csl" => include_str!("testdata/raised.csl"),
        p if p.starts_with("styles/") => include_str!("testdata/author-date.csl"),
        "locales/locales-en-GB.xml" => return Ok(include_str!("testdata/words.xml").replace("en-US", "en-GB")),
        "locales/locales-en-US.xml" => include_str!("testdata/words.xml"),
        _ => return Err("not there".into()),
    }
    .to_owned())
}

pub(crate) fn our_styles() {
    fetch_styles_with(fetched);
}

fn library() -> (tempfile::TempDir, Papers) {
    our_styles();
    let dir = tempfile::tempdir().unwrap();
    let papers = Papers::new(&dir.path().join("workspace"));
    assert_eq!(papers.import(BIB).unwrap(), json!({ "added": 3, "had": 0 }));
    (dir, papers)
}

fn text(runs: &[Run]) -> String {
    runs.iter().map(|r| r.text.as_str()).collect()
}

fn say(papers: &Papers, cites: &[&str], style: &str) -> (Vec<String>, Vec<String>) {
    let s = papers.show(&cites.iter().map(|c| (*c).to_owned()).collect::<Vec<_>>(), style).unwrap();
    (s.cites.iter().map(|c| text(&c.runs)).collect(), s.list.iter().map(|r| text(&r.runs)).collect())
}

#[test]
fn a_citation_and_its_reference_in_apa() {
    let (_d, papers) = library();
    let (cites, list) = say(&papers, &["@whit04, p. 4275", "@Goodenough2013; @vaswani", "see @whit04, pp. 4271-4273, for more", "-@whit04"], "apa");
    assert_eq!(cites, ["(Whittingham, 2004, p. 4275)", "(Goodenough & Park, 2013; Vaswani et al., 2017)", "(see Whittingham, 2004, pp. 4271–4273, for more)", "(2004)"]);
    assert_eq!(list.len(), 3);
    assert_eq!(list[0], "Goodenough, J. B., & Park, K.-S. (2013). The Li-Ion Rechargeable Battery: A Perspective. Journal of the American Chemical Society, 135(4), 1167–1176. https://doi.org/10.1021/ja3091438");
}

#[test]
fn numbers_follow_the_text() {
    let (_d, papers) = library();
    let (cites, list) = say(&papers, &["@vaswani", "@whit04", "@vaswani; @whit04"], "ieee");
    assert_eq!(cites, ["[1]", "[2]", "[1], [2]"]);
    assert!(list[0].starts_with("[1] A. Vaswani") && list[1].starts_with("[2] M. S. Whittingham"), "{list:?}");
    // One put in before them takes the first number.
    assert_eq!(say(&papers, &["@Goodenough2013", "@vaswani"], "ieee").0, ["[1]", "[2]"]);
}

#[test]
fn a_style_is_downloaded_once_and_works_without_the_internet_after() {
    fn none(_: &str) -> Res<String> {
        Err("no internet".into())
    }
    fn a_sign_in_page(_: &str) -> Res<String> {
        Ok("<html><body>Sign in to this network</body></html>".into())
    }
    let (d, papers) = library();
    let folder = d.path().join(STYLES_FOLDER);
    // Nothing is asked for before a paper is cited.
    papers.show(&["@gone".into()], "ieee").unwrap();
    assert!(!folder.exists());
    for not_there in [None, Some(none as Fetch), Some(a_sign_in_page as Fetch)] {
        let said = style_of(&folder, "chicago", not_there).err().unwrap();
        assert!(said.starts_with("the Chicago style is downloaded the first time it is used"), "{said}");
        assert!(!folder.exists(), "what is not a style is not kept");
    }
    style_of(&folder, "ieee", Some(fetched)).unwrap();
    let mut names: Vec<_> = std::fs::read_dir(&folder).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    // The style, English, and the English of its own.
    assert_eq!(names, ["ieee.csl", "locales-en-GB.xml", "locales-en-US.xml"]);
    // Another run of Mobius, offline: the same folder under a path not read before.
    let moved = d.path().join("another run");
    std::fs::rename(&folder, &moved).unwrap();
    assert_eq!(style_of(&moved, "ieee", Some(none)).unwrap().words.len(), 2);
    // One damaged on the disk is downloaded again.
    let again = d.path().join("a third");
    std::fs::rename(&moved, &again).unwrap();
    std::fs::write(again.join("ieee.csl"), "<style").unwrap();
    assert!(style_of(&again, "ieee", Some(none)).is_err());
    assert!(style_of(&again, "ieee", Some(fetched)).is_ok());
}

/// Every style offered, as its project has it today. Give it a folder holding `styles/` and `locales/` from there.
#[test]
#[ignore = "needs the real styles, which are not in the repository: set MOBIUS_CSL to a folder with them"]
fn every_real_style_can_be_read() {
    fn real(path: &str) -> Res<String> {
        std::fs::read_to_string(Path::new(&std::env::var("MOBIUS_CSL").unwrap()).join(path)).map_err(|e| e.to_string())
    }
    let (d, papers) = library();
    let all = papers.read().unwrap();
    for (id, _, _) in STYLES {
        let say = |cite: &str| shown(&all, &[cite.to_owned()], || style_of(&d.path().join("real"), id, Some(real))).unwrap();
        let (paged, bare) = (say("@whit04, p. 3"), say("-@whit04"));
        let (cite, list) = (text(&paged.cites[0].runs), text(&paged.list[0].runs));
        println!("{id}: {cite} | {} | {list}", text(&bare.cites[0].runs));
        assert!(!cite.is_empty() && list.contains("Whittingham"), "{id}: {cite} {list}");
    }
}

#[test]
fn a_paper_not_here_is_named_and_the_rest_still_shows() {
    let (_d, papers) = library();
    let s = papers.show(&["@gone2001; @vaswani".into(), "@gone2001".into()], "apa").unwrap();
    assert_eq!((text(&s.cites[0].runs), s.cites[0].missing.clone()), ("(Vaswani et al., 2017)".to_owned(), vec!["gone2001".to_owned()]));
    assert!(s.cites[1].runs.is_empty());
}

#[test]
fn the_same_paper_is_kept_once_and_a_new_one_gets_a_key() {
    let (_d, papers) = library();
    let again = papers.add(&json!({ "title": "Another wording", "DOI": "https://doi.org/10.1021/CR020731C", "custom": { "file": "Papers/a.pdf" } })).unwrap();
    assert_eq!((again["id"].as_str(), again["custom"]["file"].as_str()), (Some("whit04"), Some("Papers/a.pdf")));
    let paper = json!({ "type": "journal-article", "title": ["Räume"], "author": [{ "family": "Müller", "given": "Eva" }], "issued": { "date-parts": [[2020, 3], [2021, 1]] }, "reference": [{}] });
    let one = papers.add(&paper).unwrap();
    assert_eq!((one["id"].as_str(), one["type"].as_str()), (Some("muller2020"), Some("article-journal")));
    assert!(one.get("reference").is_none());
    let other = papers.add(&json!({ "title": "Flächen", "author": [{ "family": "Müller", "given": "Eva" }], "issued": { "raw": "2020-07-01" } })).unwrap();
    assert_eq!(other["id"], "muller2020a");
    // Two of one name in one year are told apart.
    assert_eq!(say(&papers, &["@muller2020", "@muller2020a"], "apa").0, ["(Müller, 2020a)", "(Müller, 2020b)"]);
    assert_eq!(papers.find("muller fla").unwrap().len(), 1);
    papers.edit("muller2020", &json!({ "title": "Räume, 2nd", "issued": { "raw": "2022" } })).unwrap();
    assert_eq!(papers.list().unwrap()[1]["title"], "Räume, 2nd");
    papers.remove("muller2020").unwrap();
    assert!(papers.remove("muller2020").is_err());
}

#[test]
fn a_library_that_cannot_be_read_is_not_written_over() {
    let (d, papers) = library();
    let file = d.path().join("workspace/papers/library.json");
    std::fs::write(&file, "[{ broken").unwrap();
    assert!(papers.add(&json!({ "title": "x" })).is_err());
    assert_eq!(std::fs::read_to_string(file).unwrap(), "[{ broken");
}

#[test]
fn other_programs_files_come_in() {
    our_styles();
    let dir = tempfile::tempdir().unwrap();
    let papers = Papers::new(&dir.path().join("workspace"));
    let ris = "TY  - JOUR\r\nAU  - Armand, M.\r\nAU  - Tarascon, J.-M.\r\nTI  - Building better batteries\r\nJO  - Nature\r\nVL  - 451\r\nSP  - 652\r\nEP  - 657\r\nPY  - 2008/02/01\r\nDO  - 10.1038/451652a\r\nER  - \r\n";
    assert_eq!(papers.import(ris).unwrap()["added"], 1);
    assert_eq!(say(&papers, &["@armand2008"], "apa").1, ["Armand, M., & Tarascon, J.-M. (2008). Building better batteries. Nature, 451, 652–657. https://doi.org/10.1038/451652a"]);
    let theirs = std::fs::read_to_string(dir.path().join("workspace/papers/library.json")).unwrap();
    assert_eq!(papers.import(&theirs).unwrap(), json!({ "added": 0, "had": 1 }));
    assert!(papers.import("hello").is_err());
}

#[test]
fn dois_and_arxiv_numbers_are_found_in_words() {
    assert_eq!(doi_in("https://pubs.acs.org/doi/full/10.1021/CR020731C?x=1").as_deref(), Some("10.1021/cr020731c"));
    assert_eq!(doi_in("(doi:10.1016/S0140-6736(97)11096-0).").as_deref(), Some("10.1016/s0140-6736(97)11096-0"));
    assert_eq!(doi_in("https://www.nature.com/x/10.1038/451652a.pdf").as_deref(), Some("10.1038/451652a"));
    assert_eq!(doi_in("version 10.4 / 3, and 110.1000/5"), None);
    assert_eq!(arxiv_in("arXiv:1706.03762v5 [cs.CL]").as_deref(), Some("1706.03762"));
    assert_eq!(arxiv_in("https://arxiv.org/pdf/1706.03762").as_deref(), Some("1706.03762"));
}

#[test]
fn small_marks_in_a_title_become_looks() {
    let runs = joined(titled(Run { text: "Growth of <i>E. coli</i> in CO<sub>2</sub> &amp; air, a < b".into(), ..Run::default() }));
    assert_eq!(text(&runs), "Growth of E. coli in CO2 & air, a < b");
    assert!(runs[1].italic && runs.iter().any(|r| r.text == "2" && r.raised == Some(false)));
}

#[test]
fn a_copy_has_its_citations_written_out() {
    let (_d, papers) = library();
    let md = "# Cells\n\nAs shown [@whit04, p. 3], `[@whit04]` and [mail @sam] and [@whit04](x).\n\n```\n[@whit04]\n```\n\n## References\n\n<!-- references: apa -->\n";
    let out = papers.written_out(md, "").unwrap();
    assert_eq!(out, "# Cells\n\nAs shown (Whittingham, 2004, p. 3), `[@whit04]` and [mail @sam] and [@whit04](x).\n\n```\n[@whit04]\n```\n\n## References\n\nWhittingham, M. S. (2004). Lithium Batteries and Cathode Materials. *Chemical Reviews*, *104*(10), 4271–4302. [https://doi.org/10.1021/cr020731c](<https://doi.org/10.1021/cr020731c>)\n");
    let numbered = papers.written_out("One[@whit04].\n\n<!-- references: nature -->", "<!-- reference -->").unwrap();
    assert!(numbered.starts_with("One^1^.\n\n<!-- reference -->\n1\\. M. S. Whittingham"), "{numbered}");
    assert_eq!(papers.written_out("No papers.", "").unwrap(), "No papers.");
}

#[test]
fn what_a_document_cites_is_looked_up_once_in_a_while() {
    let (_d, papers) = library();
    let day = |s: &str| s.parse::<NaiveDate>().unwrap();
    let (now, md) = (day("2027-01-06"), "As shown [@whit04, p. 3; @nobody2020], and again [@whit04], not `[@code2000]`.");
    assert_eq!(papers.to_look_up(md, now).unwrap(), (vec!["nobody2020".to_owned()], vec!["whit04".to_owned()]));
    papers.looked(&["whit04".to_owned()], now, false).unwrap();
    assert!(papers.find("whit04").unwrap()[0]["custom"]["found"].is_null());
    papers.looked(&["whit04".to_owned()], now, true).unwrap();
    assert_eq!(papers.find("whit04").unwrap()[0]["custom"]["found"], true);
    assert!(papers.to_look_up(md, now).unwrap().1.is_empty());
    assert_eq!(papers.to_look_up(md, day("2027-05-01")).unwrap().1, ["whit04"]);
    // Its details changed: what was looked up is no longer what it says.
    let paper = papers.find("whit04").unwrap().remove(0);
    papers.edit("whit04", &paper).unwrap();
    assert_eq!(papers.to_look_up(md, now).unwrap().1, ["whit04"]);
    assert_eq!(papers.to_look_up("No papers.", now).unwrap(), (vec![], vec![]));
}
