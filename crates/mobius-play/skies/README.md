# Skies

Photographed skies that come with Play, the whole way round, 3072 by 1536. The sun is taken out of each: the game's own sun
shines in its place, and can be moved. A dot is its light `c` as `c / (1 + l)`, where `l` is how bright it is, so that one
byte a colour holds both a dark field and a cloud beside the sun (src/skies.rs turns it back). `skies.json` says where each
sun stood, its light, and the colours it is painted with until the picture is there.

All are from Poly Haven (https://polyhaven.com), under CC0 1.0: free for anything, with no name needed. They came through
https://huggingface.co/datasets/leodriesch/open-hdri-1k (how bright each part is) and
https://huggingface.co/datasets/Azily/polyhaven_outdoor (the finer detail), where `from` in `skies.json` is the name.
