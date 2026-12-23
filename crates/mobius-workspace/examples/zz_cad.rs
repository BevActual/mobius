use mobius_workspace::cad::{build_view,Built};
use manifold3d::Manifold;
fn one(b:&Built,i:usize)->Manifold{let c=&b.components[i];let mut map=std::collections::HashMap::new();let mut p=vec![];let mut t=vec![];for k in c.first*3..(c.first+c.count)*3{let v=b.triangles[k];let n=*map.entry(v).or_insert_with(||{let j=(p.len()/3) as u64;let q=v as usize*3;p.extend([b.positions[q] as f64,b.positions[q+1] as f64,b.positions[q+2] as f64]);j});t.push(n as u64);}Manifold::from_mesh_f64(&p,3,&t).unwrap_or_else(|e|{println!("BAD {} {e:?}",c.id);Manifold::empty()})}
fn main(){let mut v:serde_json::Value=serde_json::from_str(&std::fs::read_to_string(std::env::args().nth(1).unwrap()).unwrap()).unwrap();
let t=std::time::Instant::now();let b=build_view(&v.to_string(),&|_|None).unwrap();println!("view {:?} tris {} problems {:?}",t.elapsed(),b.triangles.len()/3,b.problems);
v.as_object_mut().unwrap().remove("section");let b=build_view(&v.to_string(),&|_|None).unwrap();println!("whole tris {} {:?} {:?} problems {:?}",b.triangles.len()/3,b.min,b.max,b.problems);
let m:Vec<_>=(0..b.components.len()).map(|i|one(&b,i)).collect();
for (i,c) in b.components.iter().enumerate(){println!("{:8} tris {:6} vol {:9.1} pieces {}",c.id,c.count,c.volume,m[i].decompose().len());}
for i in 0..m.len(){for j in 0..i{let v=m[i].intersection(&m[j]).volume();if v>0.5{println!("overlap {} {} {:.2}",b.components[i].id,b.components[j].id,v)}}}}
