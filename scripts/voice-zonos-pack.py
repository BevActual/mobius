"""Makes ZONOS3-Mini's decoder smaller: its matrices and lookup tables packed to 8 bits (ggml's Q8_0).

    pip install gguf
    python scripts/voice-zonos-pack.py zac-keep2.gguf zac-q8.gguf

452 MB becomes 198 MB, and mobius-actor holds 0.95 GB at its peak instead of 1.42 GB, because on a processor the
original is unpacked to 32 bits. The same line decoded both ways differs by 31 dB; it is no quicker
(docs/design/voice-models.md).
"""

import re
import sys

import numpy as np
from gguf import GGMLQuantizationType, GGUFReader, GGUFValueType, GGUFWriter
from gguf.quants import quantize

# What the decoder's loader (zac.cpp) takes packed: the transformer's and the heads' matrices, and the code tables.
PACKED = re.compile(r"(stage\.\d+\.(l\d+\.(ffn\d|qkv|wo)|in|out)|(sem_)?head\.(\d+\.pw\d|out(\.\d+)?))\.weight$|\.table$")

source, target = sys.argv[1:3]
reader = GGUFReader(source)
writer = GGUFWriter(target, reader.fields["general.architecture"].contents())
for name, field in reader.fields.items():
    if name.startswith("GGUF.") or name == "general.architecture":
        continue
    kind = field.types[0]
    writer.add_key_value(name, field.contents(), kind, sub_type=field.types[-1] if kind == GGUFValueType.ARRAY else None)
packed = 0
for tensor in reader.tensors:
    if PACKED.search(tensor.name) and tensor.shape[0] % 32 == 0:
        q8 = GGMLQuantizationType.Q8_0
        writer.add_tensor(tensor.name, quantize(np.asarray(tensor.data, dtype=np.float32), q8), raw_dtype=q8)
        packed += 1
    else:
        writer.add_tensor(tensor.name, np.asarray(tensor.data), raw_dtype=tensor.tensor_type)
writer.write_header_to_file()
writer.write_kv_data_to_file()
writer.write_tensors_to_file()
writer.close()
print(f"{packed} of {len(reader.tensors)} packed")
