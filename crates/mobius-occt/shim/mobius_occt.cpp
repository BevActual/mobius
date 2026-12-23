// Mobius's CAD kernel shim over Open CASCADE: see mobius_occt.h.
#include "mobius_occt.h"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepFilletAPI_MakeChamfer.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepOffsetAPI_MakeThickSolid.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeRevol.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GCPnts_QuasiUniformDeflection.hxx>
#include <HLRAlgo_Projector.hxx>
#include <HLRBRep_Algo.hxx>
#include <HLRBRep_HLRToShape.hxx>
#include <GProp_GProps.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <Message.hxx>
#include <Message_Messenger.hxx>
#include <Message_PrinterOStream.hxx>
#include <Interface_InterfaceModel.hxx>
#include <Interface_Static.hxx>
#include <Poly_Triangulation.hxx>
#include <STEPConstruct.hxx>
#include <STEPControl_Reader.hxx>
#include <STEPControl_Writer.hxx>
#include <Standard_Failure.hxx>
#include <StepBasic_Product.hxx>
#include <StepBasic_ProductDefinition.hxx>
#include <StepBasic_ProductDefinitionFormation.hxx>
#include <StepRepr_PropertyDefinition.hxx>
#include <StepRepr_Representation.hxx>
#include <StepRepr_RepresentationItem.hxx>
#include <StepShape_ShapeDefinitionRepresentation.hxx>
#include <TCollection_HAsciiString.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_IndexedMapOfShape.hxx>
#include <TopTools_ListOfShape.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Iterator.hxx>
#include <TransferBRep.hxx>
#include <Transfer_Binder.hxx>
#include <Transfer_FinderProcess.hxx>
#include <Transfer_TransientProcess.hxx>
#include <XSControl_TransferReader.hxx>
#include <XSControl_TransferWriter.hxx>
#include <XSControl_WorkSession.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <cmath>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

// `solids`: its solids with their names, known when it came from STEP or from occt_together; otherwise found when asked.
struct occt_shape {
  TopoDS_Shape shape;
  std::vector<std::pair<TopoDS_Shape, std::string>> solids;
};

static thread_local std::string last_error;

static void fail(const std::string &why) { last_error = why; }
static occt_shape *wrap(const TopoDS_Shape &s) {
  if (s.IsNull()) { fail("the kernel made nothing"); return nullptr; }
  return new occt_shape{s, {}};
}

// Every call runs inside this, so an OCCT exception becomes an error message rather than a crash.
template <typename F, typename R> static R guard(R failed, F &&f) {
  try {
    last_error.clear();
    return f();
  } catch (Standard_Failure &e) {
    fail(e.GetMessageString() && *e.GetMessageString() ? e.GetMessageString() : e.DynamicType()->Name());
  } catch (std::exception &e) {
    fail(e.what());
  } catch (...) {
    fail("the kernel failed");
  }
  return failed;
}

static std::vector<std::pair<TopoDS_Shape, std::string>> solids_of(const occt_shape *s) {
  if (!s->solids.empty()) return s->solids;
  std::vector<std::pair<TopoDS_Shape, std::string>> out;
  for (TopExp_Explorer e(s->shape, TopAbs_SOLID); e.More(); e.Next()) out.emplace_back(e.Current(), std::string());
  return out;
}

static std::string text_of(const Handle(TCollection_HAsciiString) &t) {
  if (t.IsNull()) return {};
  std::string s = t->ToCString();
  const size_t a = s.find_first_not_of(" \t\r\n"), b = s.find_last_not_of(" \t\r\n");
  return a == std::string::npos ? std::string() : s.substr(a, b - a + 1);
}

// A solid by the shape it shares with its other places in the file.
using Names = std::unordered_map<const Standard_Transient *, std::string>;

// Every solid below `s` in the file's order, each where the assembly puts it, named after itself when a product holds
// several and after its product otherwise.
static void gather(const TopoDS_Shape &s, const Names &products, const Names &bodies, std::string product, std::vector<std::pair<TopoDS_Shape, std::string>> &out) {
  const auto own = products.find(s.TShape().get());
  if (own != products.end() && !own->second.empty()) product = own->second;
  if (s.ShapeType() == TopAbs_SOLID) {
    const auto body = bodies.find(s.TShape().get());
    out.emplace_back(s, product.empty() && body != bodies.end() ? body->second : product);
    return;
  }
  if (s.ShapeType() > TopAbs_SOLID) return;
  const size_t from = out.size();
  int inside = 0;
  bool all_solids = true;
  for (TopoDS_Iterator it(s); it.More(); it.Next(), inside++) {
    if (it.Value().ShapeType() != TopAbs_SOLID) all_solids = false;
    gather(it.Value(), products, bodies, product, out);
  }
  if (inside < 2 || !all_solids) return;
  for (size_t i = from; i < out.size(); i++) {
    if (products.count(out[i].first.TShape().get())) continue;
    const auto body = bodies.find(out[i].first.TShape().get());
    if (body != bodies.end() && !body->second.empty()) out[i].second = body->second;
  }
}

extern "C" {

int occt_abi(void) {
  // Mobius opens the library and asks this first: OCCT's own reports to the console are turned off here, once.
  static const bool quiet = [] {
    Message::DefaultMessenger()->RemovePrinters(STANDARD_TYPE(Message_PrinterOStream));
    return true;
  }();
  (void)quiet;
  return MOBIUS_OCCT_ABI;
}
const char *occt_error(void) { return last_error.c_str(); }

occt_shape *occt_box(double w, double d, double h) {
  return guard<>((occt_shape *)nullptr, [&] { return wrap(BRepPrimAPI_MakeBox(gp_Pnt(-w / 2, -d / 2, 0), w, d, h).Shape()); });
}

occt_shape *occt_cylinder(double r, double r2, double h) {
  return guard<>((occt_shape *)nullptr, [&] {
    if (std::abs(r - r2) < 1e-9) return wrap(BRepPrimAPI_MakeCylinder(r, h).Shape());
    return wrap(BRepPrimAPI_MakeCone(r, r2, h).Shape());
  });
}

occt_shape *occt_sphere(double r) {
  return guard<>((occt_shape *)nullptr, [&] { return wrap(BRepPrimAPI_MakeSphere(r).Shape()); });
}

occt_shape *occt_torus(double r, double tube) {
  return guard<>((occt_shape *)nullptr, [&] { return wrap(BRepPrimAPI_MakeTorus(r, tube).Shape()); });
}

/* A flat face from an outline; an edge with a bulge (tan of a quarter of the angle it turns through, as DXF has it:
   positive turns anticlockwise) is an exact arc of a circle through its two ends and the middle of its bow. */
static TopoDS_Face outline_face(const double *pts, const double *bulges, int n, bool upright) {
  auto at = [&](double a, double b) { return upright ? gp_Pnt(a, 0, b) : gp_Pnt(a, b, 0); };
  BRepBuilderAPI_MakeWire wire;
  for (int i = 0; i < n; i++) {
    int j = (i + 1) % n;
    double ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[j * 2], by = pts[j * 2 + 1];
    double dx = bx - ax, dy = by - ay, c = std::sqrt(dx * dx + dy * dy);
    if (c < 1e-9) continue;
    double bulge = bulges ? bulges[i] : 0.0;
    if (std::abs(bulge) > 1e-9) {
      double s = bulge * c / 2;
      double mx = (ax + bx) / 2 + dy / c * s, my = (ay + by) / 2 - dx / c * s;
      GC_MakeArcOfCircle arc(at(ax, ay), at(mx, my), at(bx, by));
      if (!arc.IsDone()) throw Standard_Failure("an arc in the outline could not be made");
      wire.Add(BRepBuilderAPI_MakeEdge(arc.Value()).Edge());
    } else {
      wire.Add(BRepBuilderAPI_MakeEdge(at(ax, ay), at(bx, by)).Edge());
    }
    if (!wire.IsDone()) throw Standard_Failure("the outline is not a closed line");
  }
  if (!wire.IsDone() || !wire.Wire().Closed()) throw Standard_Failure("the outline is not a closed line");
  BRepBuilderAPI_MakeFace face(wire.Wire(), Standard_True);
  if (!face.IsDone()) throw Standard_Failure("the outline does not make a flat face");
  return face.Face();
}

occt_shape *occt_prism(const double *xy, const double *bulges, int n, double h) {
  return guard<>((occt_shape *)nullptr, [&] {
    if (n < 3) { fail("an outline needs three points"); return (occt_shape *)nullptr; }
    return wrap(BRepPrimAPI_MakePrism(outline_face(xy, bulges, n, false), gp_Vec(0, 0, h)).Shape());
  });
}

occt_shape *occt_revolve(const double *rz, const double *bulges, int n) {
  return guard<>((occt_shape *)nullptr, [&] {
    if (n < 3) { fail("an outline needs three points"); return (occt_shape *)nullptr; }
    return wrap(BRepPrimAPI_MakeRevol(outline_face(rz, bulges, n, true), gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1))).Shape());
  });
}

occt_shape *occt_transformed(const occt_shape *s, const double *m) {
  return guard<>((occt_shape *)nullptr, [&] {
    gp_Trsf t;
    t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
    return wrap(BRepBuilderAPI_Transform(s->shape, t, Standard_True).Shape());
  });
}

occt_shape *occt_boolean(const occt_shape *a, const occt_shape *b, int op) {
  return guard<>((occt_shape *)nullptr, [&] {
    TopoDS_Shape out;
    if (op == 1) { BRepAlgoAPI_Cut c(a->shape, b->shape); if (!c.IsDone()) { fail("the cut failed"); return (occt_shape *)nullptr; } out = c.Shape(); }
    else if (op == 2) { BRepAlgoAPI_Common c(a->shape, b->shape); if (!c.IsDone()) { fail("keeping the overlap failed"); return (occt_shape *)nullptr; } out = c.Shape(); }
    else { BRepAlgoAPI_Fuse c(a->shape, b->shape); if (!c.IsDone()) { fail("joining failed"); return (occt_shape *)nullptr; } c.SimplifyResult(); out = c.Shape(); }
    return wrap(out);
  });
}

occt_shape *occt_fillet(const occt_shape *s, double r, const int *edges, int n) {
  return guard<>((occt_shape *)nullptr, [&] {
    TopTools_IndexedMapOfShape all;
    TopExp::MapShapes(s->shape, TopAbs_EDGE, all);
    BRepFilletAPI_MakeFillet fillet(s->shape);
    if (n <= 0) for (int i = 1; i <= all.Extent(); i++) fillet.Add(r, TopoDS::Edge(all(i)));
    else for (int i = 0; i < n; i++) {
      if (edges[i] < 0 || edges[i] >= all.Extent()) { fail("there is no edge " + std::to_string(edges[i])); return (occt_shape *)nullptr; }
      fillet.Add(r, TopoDS::Edge(all(edges[i] + 1)));
    }
    fillet.Build();
    if (!fillet.IsDone()) { fail("the edges could not be rounded that much"); return (occt_shape *)nullptr; }
    return wrap(fillet.Shape());
  });
}

occt_shape *occt_shell(const occt_shape *s, double thickness, const int *faces, int n) {
  return guard<>((occt_shape *)nullptr, [&] {
    TopTools_IndexedMapOfShape all;
    TopExp::MapShapes(s->shape, TopAbs_FACE, all);
    TopTools_ListOfShape open;
    for (int i = 0; i < n; i++) {
      if (faces[i] < 0 || faces[i] >= all.Extent()) { fail("there is no face " + std::to_string(faces[i])); return (occt_shape *)nullptr; }
      open.Append(all(faces[i] + 1));
    }
    BRepOffsetAPI_MakeThickSolid shell;
    shell.MakeThickSolidByJoin(s->shape, open, -std::abs(thickness), 1e-3);
    if (!shell.IsDone()) { fail("the walls could not be made that thick"); return (occt_shape *)nullptr; }
    return wrap(shell.Shape());
  });
}

occt_shape *occt_chamfer(const occt_shape *s, double d, const int *edges, int n) {
  return guard<>((occt_shape *)nullptr, [&] {
    TopTools_IndexedMapOfShape all;
    TopExp::MapShapes(s->shape, TopAbs_EDGE, all);
    BRepFilletAPI_MakeChamfer chamfer(s->shape);
    if (n <= 0) for (int i = 1; i <= all.Extent(); i++) chamfer.Add(d, TopoDS::Edge(all(i)));
    else for (int i = 0; i < n; i++) {
      if (edges[i] < 0 || edges[i] >= all.Extent()) { fail("there is no edge " + std::to_string(edges[i])); return (occt_shape *)nullptr; }
      chamfer.Add(d, TopoDS::Edge(all(edges[i] + 1)));
    }
    chamfer.Build();
    if (!chamfer.IsDone()) { fail("the edges could not be bevelled that much"); return (occt_shape *)nullptr; }
    return wrap(chamfer.Shape());
  });
}

int occt_edges(const occt_shape *s, double *out, int max) {
  return guard<>(-1, [&] {
    TopTools_IndexedMapOfShape all;
    TopExp::MapShapes(s->shape, TopAbs_EDGE, all);
    for (int i = 0; i < all.Extent() && i < max; i++) {
      const TopoDS_Edge &e = TopoDS::Edge(all(i + 1));
      double *o = out + i * 7;
      for (int k = 0; k < 7; k++) o[k] = 0;
      if (BRep_Tool::Degenerated(e)) { o[6] = 2; continue; }
      BRepAdaptor_Curve c(e);
      gp_Pnt p;
      gp_Vec v;
      c.D1((c.FirstParameter() + c.LastParameter()) / 2, p, v);
      if (v.Magnitude() > 1e-12) v.Normalize();
      o[0] = p.X(); o[1] = p.Y(); o[2] = p.Z();
      o[3] = v.X(); o[4] = v.Y(); o[5] = v.Z();
      o[6] = c.GetType() == GeomAbs_Line ? 0 : c.GetType() == GeomAbs_Circle ? 1 : 2;
    }
    return all.Extent();
  });
}

int occt_faces(const occt_shape *s, double *out, int max) {
  return guard<>(-1, [&] {
    TopTools_IndexedMapOfShape all;
    TopExp::MapShapes(s->shape, TopAbs_FACE, all);
    for (int i = 0; i < all.Extent() && i < max; i++) {
      const TopoDS_Face &f = TopoDS::Face(all(i + 1));
      double *o = out + i * 7;
      for (int k = 0; k < 7; k++) o[k] = 0;
      GProp_GProps g;
      BRepGProp::SurfaceProperties(f, g);
      gp_Pnt m = g.CentreOfMass();
      o[0] = m.X(); o[1] = m.Y(); o[2] = m.Z();
      BRepAdaptor_Surface a(f);
      if (a.GetType() == GeomAbs_Plane) {
        gp_Dir d = a.Plane().Axis().Direction();
        // The way out of the solid: the plane's own normal, turned for a left-handed plane and a reversed face.
        if (!a.Plane().Position().Direct()) d.Reverse();
        if (f.Orientation() == TopAbs_REVERSED) d.Reverse();
        o[3] = d.X(); o[4] = d.Y(); o[5] = d.Z();
        o[6] = 0;
      } else o[6] = a.GetType() == GeomAbs_Cylinder ? 1 : 2;
    }
    return all.Extent();
  });
}

double occt_volume(const occt_shape *s) {
  return guard<>(-1.0, [&] { GProp_GProps p; BRepGProp::VolumeProperties(s->shape, p); return p.Mass(); });
}

int occt_valid(const occt_shape *s) {
  return guard<>(-1, [&] { return BRepCheck_Analyzer(s->shape).IsValid() ? 1 : 0; });
}

int occt_counts(const occt_shape *s, int *faces, int *edges) {
  return guard<>(-1, [&] {
    TopTools_IndexedMapOfShape f, e;
    TopExp::MapShapes(s->shape, TopAbs_FACE, f);
    TopExp::MapShapes(s->shape, TopAbs_EDGE, e);
    *faces = f.Extent();
    *edges = e.Extent();
    return 0;
  });
}

int occt_bounds(const occt_shape *s, double *out) {
  return guard<>(-1, [&] {
    Bnd_Box b;
    BRepBndLib::AddOptimal(s->shape, b, Standard_False, Standard_False);
    if (b.IsVoid()) { fail("the shape is empty"); return -1; }
    b.Get(out[0], out[1], out[2], out[3], out[4], out[5]);
    return 0;
  });
}

occt_shape *occt_together(const occt_shape *const *all, const char *const *names, int n) {
  return guard<>((occt_shape *)nullptr, [&] {
    if (n < 1) { fail("there is nothing to put together"); return (occt_shape *)nullptr; }
    TopoDS_Compound c;
    BRep_Builder b;
    b.MakeCompound(c);
    std::vector<std::pair<TopoDS_Shape, std::string>> solids;
    for (int i = 0; i < n; i++) {
      const std::string name = names && names[i] ? names[i] : "";
      for (const auto &one : solids_of(all[i])) {
        b.Add(c, one.first);
        solids.emplace_back(one.first, name.empty() ? one.second : name);
      }
    }
    if (solids.empty()) { fail("there are no solids to put together"); return (occt_shape *)nullptr; }
    return new occt_shape{c, solids};
  });
}

int occt_solids(const occt_shape *s) {
  return guard<>(-1, [&] { return (int)solids_of(s).size(); });
}
occt_shape *occt_solid(const occt_shape *s, int i) {
  return guard<>((occt_shape *)nullptr, [&] {
    const auto all = solids_of(s);
    if (i < 0 || i >= (int)all.size()) { fail("it has no solid with that number"); return (occt_shape *)nullptr; }
    return new occt_shape{all[i].first, {all[i]}};
  });
}
const char *occt_solid_name(const occt_shape *s, int i) {
  return i < 0 || i >= (int)s->solids.size() ? "" : s->solids[i].second.c_str();
}

int occt_write_step(const occt_shape *s, const char *path) {
  return guard<>(-1, [&] {
    Interface_Static::SetCVal("write.step.unit", "MM");
    STEPControl_Writer w;
    if (w.Transfer(s->shape, STEPControl_AsIs) != IFSelect_RetDone) { fail("the shape could not be put into STEP"); return -1; }
    const Handle(Transfer_FinderProcess) made = w.WS()->TransferWriter()->FinderProcess();
    std::unordered_map<StepRepr_RepresentationItem *, Handle(TCollection_HAsciiString)> names;
    for (const auto &one : s->solids) {
      if (one.second.empty()) continue;
      const Handle(StepRepr_RepresentationItem) item = STEPConstruct::FindEntity(made, one.first);
      if (!item.IsNull()) names[item.get()] = new TCollection_HAsciiString(one.second.c_str());
    }
    // The solid, and the product it is the only solid of: most programs show the product's name.
    const Handle(Interface_InterfaceModel) model = w.WS()->Model();
    for (int i = 1; i <= model->NbEntities() && !names.empty(); i++) {
      const Handle(StepShape_ShapeDefinitionRepresentation) sdr = Handle(StepShape_ShapeDefinitionRepresentation)::DownCast(model->Value(i));
      if (sdr.IsNull() || sdr->UsedRepresentation().IsNull()) continue;
      Handle(TCollection_HAsciiString) name;
      int found = 0;
      for (int k = 1; k <= sdr->UsedRepresentation()->NbItems(); k++) {
        const auto n = names.find(sdr->UsedRepresentation()->ItemsValue(k).get());
        if (n != names.end()) { name = n->second; found++; }
      }
      const Handle(StepRepr_PropertyDefinition) about = sdr->Definition().PropertyDefinition();
      if (found != 1 || about.IsNull()) continue;
      const Handle(StepBasic_ProductDefinition) product = about->Definition().ProductDefinition();
      if (product.IsNull() || product->Formation().IsNull() || product->Formation()->OfProduct().IsNull()) continue;
      product->Formation()->OfProduct()->SetName(name);
      product->Formation()->OfProduct()->SetId(name);
    }
    for (auto &n : names) n.first->SetName(n.second);
    if (w.Write(path) != IFSelect_RetDone) { fail("the STEP file could not be written"); return -1; }
    return 0;
  });
}

occt_shape *occt_read_step(const char *path) {
  return guard<>((occt_shape *)nullptr, [&] {
    STEPControl_Reader r;
    if (r.ReadFile(path) != IFSelect_RetDone) { fail("the file could not be read as STEP"); return (occt_shape *)nullptr; }
    if (r.TransferRoots() == 0) { fail("the STEP file has no shapes in it"); return (occt_shape *)nullptr; }
    occt_shape *out = wrap(r.OneShape());
    if (!out) return out;
    // What the file calls its products, and the solids in them.
    Names products, bodies;
    const Handle(Transfer_TransientProcess) made = r.WS()->TransferReader()->TransientProcess();
    for (int i = 1; i <= made->NbMapped(); i++) {
      const Handle(Standard_Transient) e = made->Mapped(i);
      const Handle(StepBasic_ProductDefinition) product = Handle(StepBasic_ProductDefinition)::DownCast(e);
      const Handle(StepRepr_RepresentationItem) item = Handle(StepRepr_RepresentationItem)::DownCast(e);
      if (product.IsNull() && item.IsNull()) continue;
      const TopoDS_Shape shape = TransferBRep::ShapeResult(made, e);
      if (shape.IsNull()) continue;
      if (!item.IsNull()) { if (shape.ShapeType() == TopAbs_SOLID) bodies[shape.TShape().get()] = text_of(item->Name()); continue; }
      const Handle(StepBasic_ProductDefinitionFormation) form = product->Formation();
      if (form.IsNull() || form->OfProduct().IsNull()) continue;
      std::string name = text_of(form->OfProduct()->Name());
      if (name.empty()) name = text_of(form->OfProduct()->Id());
      // OCCT's own stand-in for a product nobody named.
      if (name.rfind("Open CASCADE STEP translator", 0) == 0) continue;
      products[shape.TShape().get()] = name;
    }
    gather(out->shape, products, bodies, "", out->solids);
    return out;
  });
}

int occt_mesh_of(const occt_shape *s, double tolerance, occt_mesh *out) {
  return guard<>(-1, [&] {
    std::memset(out, 0, sizeof *out);
    BRepMesh_IncrementalMesh(s->shape, tolerance, Standard_False, 0.5, Standard_True);
    std::vector<float> pos;
    std::vector<unsigned> idx, face;
    TopTools_IndexedMapOfShape faces;
    TopExp::MapShapes(s->shape, TopAbs_FACE, faces);
    for (int f = 1; f <= faces.Extent(); f++) {
      const TopoDS_Face &F = TopoDS::Face(faces(f));
      TopLoc_Location loc;
      Handle(Poly_Triangulation) t = BRep_Tool::Triangulation(F, loc);
      if (t.IsNull()) continue;
      const gp_Trsf tr = loc.Transformation();
      const unsigned base = (unsigned)(pos.size() / 3);
      for (int i = 1; i <= t->NbNodes(); i++) {
        gp_Pnt p = t->Node(i).Transformed(tr);
        pos.push_back((float)p.X()); pos.push_back((float)p.Y()); pos.push_back((float)p.Z());
      }
      const bool flip = F.Orientation() == TopAbs_REVERSED;
      for (int i = 1; i <= t->NbTriangles(); i++) {
        int a, b, c;
        t->Triangle(i).Get(a, b, c);
        if (flip) std::swap(b, c);
        idx.push_back(base + a - 1); idx.push_back(base + b - 1); idx.push_back(base + c - 1);
        face.push_back((unsigned)(f - 1));
      }
    }
    out->corners = (unsigned)(pos.size() / 3);
    out->triangles = (unsigned)face.size();
    out->positions = (float *)std::malloc(sizeof(float) * (pos.size() ? pos.size() : 1));
    out->indices = (unsigned *)std::malloc(sizeof(unsigned) * (idx.size() ? idx.size() : 1));
    out->faces = (unsigned *)std::malloc(sizeof(unsigned) * (face.size() ? face.size() : 1));
    if (!out->positions || !out->indices || !out->faces) { occt_free_mesh(out); fail("out of memory"); return -1; }
    std::memcpy(out->positions, pos.data(), sizeof(float) * pos.size());
    std::memcpy(out->indices, idx.data(), sizeof(unsigned) * idx.size());
    std::memcpy(out->faces, face.data(), sizeof(unsigned) * face.size());
    return 0;
  });
}

void occt_free_mesh(occt_mesh *m) {
  if (!m) return;
  std::free(m->positions); std::free(m->indices); std::free(m->faces);
  std::memset(m, 0, sizeof *m);
}

void occt_free(occt_shape *s) { delete s; }

int occt_drawing(const occt_shape *s, const double *look, const double *right, double tolerance, occt_lines *out) {
  std::memset(out, 0, sizeof *out);
  return guard<>(-1, [&] {
    // The projector looks down its own -z, so its z points back at the one looking.
    gp_Ax2 ax(gp_Pnt(0, 0, 0), gp_Dir(-look[0], -look[1], -look[2]), gp_Dir(right[0], right[1], right[2]));
    Handle(HLRBRep_Algo) algo = new HLRBRep_Algo();
    algo->Add(s->shape);
    algo->Projector(HLRAlgo_Projector(ax));
    algo->Update();
    algo->Hide();
    HLRBRep_HLRToShape shapes(algo);
    std::vector<double> xy;
    std::vector<unsigned> starts;
    std::vector<unsigned char> hidden;
    auto take = [&](const TopoDS_Shape &c, bool behind) {
      if (c.IsNull()) return;
      for (TopExp_Explorer e(c, TopAbs_EDGE); e.More(); e.Next()) {
        BRepAdaptor_Curve curve(TopoDS::Edge(e.Current()));
        starts.push_back((unsigned)(xy.size() / 2));
        hidden.push_back(behind ? 1 : 0);
        GCPnts_QuasiUniformDeflection pieces(curve, tolerance);
        if (pieces.IsDone() && pieces.NbPoints() >= 2) {
          for (int i = 1; i <= pieces.NbPoints(); i++) { gp_Pnt p = pieces.Value(i); xy.push_back(p.X()); xy.push_back(p.Y()); }
        } else {
          gp_Pnt a = curve.Value(curve.FirstParameter()), b = curve.Value(curve.LastParameter());
          xy.insert(xy.end(), {a.X(), a.Y(), b.X(), b.Y()});
        }
      }
    };
    take(shapes.VCompound(), false);
    take(shapes.OutLineVCompound(), false);
    take(shapes.HCompound(), true);
    take(shapes.OutLineHCompound(), true);
    starts.push_back((unsigned)(xy.size() / 2));
    out->lines = (unsigned)hidden.size();
    out->points = (unsigned)(xy.size() / 2);
    out->xy = (double *)std::malloc(sizeof(double) * (xy.size() + 1));
    out->starts = (unsigned *)std::malloc(sizeof(unsigned) * starts.size());
    out->hidden = (unsigned char *)std::malloc(hidden.size() + 1);
    if (!out->xy || !out->starts || !out->hidden) { occt_free_lines(out); fail("out of memory"); return -1; }
    std::memcpy(out->xy, xy.data(), sizeof(double) * xy.size());
    std::memcpy(out->starts, starts.data(), sizeof(unsigned) * starts.size());
    if (!hidden.empty()) std::memcpy(out->hidden, hidden.data(), hidden.size());
    return 0;
  });
}

void occt_free_lines(occt_lines *l) {
  if (!l) return;
  std::free(l->xy); std::free(l->starts); std::free(l->hidden);
  std::memset(l, 0, sizeof *l);
}

}  // extern "C"
