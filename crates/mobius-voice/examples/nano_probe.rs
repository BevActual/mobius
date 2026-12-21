//! Lists Chatterbox Nano's ONNX inputs and outputs through sherpa-onnx's onnxruntime: nano_probe <model dir>.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    // sherpa-onnx's library is what brings OrtGetApiBase in; touching it keeps the linker from dropping it.
    let _ = sherpa_onnx::OfflineTts::create;
    let dir = std::path::PathBuf::from(std::env::args().nth(1).ok_or("model dir")?);
    let env = ort::environment::init().with_name("nano").build()?;
    for name in ["embed_tokens_fp16", "speech_encoder_q4f16", "language_model_q4f16", "conditional_decoder_q4"] {
        let s = ort::session::Session::builder(&env)?.commit_from_file(dir.join("onnx").join(format!("{name}.onnx")))?;
        println!("== {name}");
        for i in s.inputs() { println!("  in  {} {:?}", i.name(), i.dtype()); }
        for o in s.outputs() { println!("  out {} {:?}", o.name(), o.dtype()); }
    }
    Ok(())
}
