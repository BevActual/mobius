use super::*;

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("mobius-maps-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn a_city_is_known_here_and_a_name_with_its_country_tells_two_apart() {
    let paris = find::in_cities("paris");
    assert_eq!(paris[0]["where"].as_str().unwrap().rsplit(", ").next(), Some("France"));
    let texas = find::in_cities("Paris, Texas");
    assert!(texas.iter().all(|p| p["where"].as_str().unwrap().contains("Texas")), "{texas:?}");
    assert_eq!(find::in_cities("São Paulo")[0]["name"], find::in_cities("sao paulo")[0]["name"]);
    // Part of a name is not a city, and neither is an address.
    assert!(find::in_cities("Pari").is_empty() && find::in_cities("12 Rue Grimaldi, Monaco").is_empty());
}

#[test]
fn an_address_is_called_by_its_number_and_street() {
    let said = br#"[{"name":"","display_name":"12, Rue Grimaldi, La Condamine, Monaco, 98000, Monaco","lat":"43.7340","lon":"7.4203","type":"house"},
        {"name":"Louvre Museum","display_name":"Louvre Museum, Rue de Rivoli, Paris, France","lat":"48.8611","lon":"2.3380","type":"museum"},
        {"name":"Nowhere","display_name":"Nowhere","lat":"no","lon":"1","type":"x"}]"#;
    let places = find::read(said);
    assert_eq!(places.len(), 2);
    assert_eq!((places[0]["name"].as_str(), places[0]["where"].as_str()), (Some("12 Rue Grimaldi"), Some("La Condamine, Monaco, 98000, Monaco")));
    assert_eq!(places[1]["name"], "Louvre Museum");
    assert!(find::read(b"<html>").is_empty());
}

#[test]
fn a_kept_tile_needs_no_internet_and_the_oldest_go_when_there_are_too_many() {
    let dir = folder("tiles");
    let streets = Streets::new(dir.clone());
    std::fs::create_dir_all(dir.join("3/1")).unwrap();
    std::fs::write(dir.join("3/1/2.pbf"), b"streets").unwrap();
    assert_eq!(streets.tile(3, 1, 2).unwrap(), b"streets");
    assert!(streets.tile(3, 8, 0).is_err() && streets.tile(20, 0, 0).is_err());
    for n in 0..5u64 {
        let file = dir.join(format!("3/1/{}.pbf", n + 10));
        std::fs::write(&file, vec![0u8; 100]).unwrap();
        std::fs::File::open(&file).and_then(|f| f.set_modified(SystemTime::now() - Duration::from_secs(1000 - n))).unwrap();
    }
    drop_oldest(&dir, 1000);
    assert_eq!(files(&dir).len(), 6, "under the limit nothing goes");
    drop_oldest(&dir, 400);
    let left: Vec<_> = files(&dir).into_iter().filter_map(|f| f.1.file_stem()?.to_str().map(str::to_owned)).collect();
    assert!(!left.contains(&"10".into()) && left.contains(&"14".into()) && streets.kept() <= 320, "{left:?}");
    streets.forget().unwrap();
    assert_eq!(streets.kept(), 0);
}

#[test]
fn a_packed_tile_is_unpacked() {
    use std::io::Write;
    let mut z = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    z.write_all(b"a tile").unwrap();
    assert_eq!(unpacked(z.finish().unwrap()).unwrap(), b"a tile");
    assert_eq!(unpacked(b"plain".to_vec()).unwrap(), b"plain");
}
