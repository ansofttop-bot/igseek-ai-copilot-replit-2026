"""Read only the two verified Origin V5 adapter files from its frozen archive."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import json

ARCHIVE_SHA256 = '491849c3ae76d64f02a4a1aea75a2d47d56e6187883468880f64e604cdbdc5fc'
BASE_ID = 'Qwen/Qwen3.5-9B'
BASE_REVISION = 'c202236235762e1c871ad0ccb60c8ee5ba337b9a'
MODEL_ID = 'igseek-origin-v5'
FILES = ('adapter_config.json', 'adapter_model.safetensors')

def extract_verified_adapter(archive: Path, destination: Path) -> Path:
    digest = sha256()
    with archive.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            digest.update(block)
    if digest.hexdigest() != ARCHIVE_SHA256:
        raise ValueError('Origin V5 checkpoint digest mismatch')
    with ZipFile(archive) as z:
        for name in FILES:
            matches = [i for i in z.infolist() if i.filename == name]
            if len(matches) != 1 or not 0 < matches[0].file_size <= 32 * 1024 * 1024:
                raise ValueError('Unexpected adapter archive contents')
        config = json.loads(z.read(FILES[0]))
        if config.get('base_model_name_or_path') != BASE_ID or config.get('peft_type') != 'LORA' or config.get('r') != 8:
            raise ValueError('Unexpected Origin V5 adapter configuration')
        if config.get('modules_to_save') or set(config.get('target_modules', [])) != {'q_proj', 'k_proj', 'v_proj', 'o_proj'}:
            raise ValueError('Unexpected adapter modules')
        destination.mkdir(mode=0o700, parents=True, exist_ok=True)
        for name in FILES:
            with (destination / name).open('xb') as f:
                f.write(z.read(name))
    return destination
