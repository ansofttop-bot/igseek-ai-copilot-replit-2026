"""Explicitly private inference service for the verified Origin V5 checkpoint.
Run on an authorized GPU server, not a free hosted notebook or public tunnel.
The bearer secret belongs to the IGseek server, not browsers or model clients.
"""
from contextlib import asynccontextmanager
from pathlib import Path
import hmac
import os
import tempfile
import threading
from typing import Literal
from fastapi import FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from checkpoint import ARCHIVE_SHA256, BASE_ID, BASE_REVISION, MODEL_ID, extract_verified_adapter

SYSTEM = 'You are IGseek Origin, an experimental text-only assistant. No external tools are connected; do not claim to have performed actions or accessed live data. Be accurate and explicit about uncertainty. Do not provide dangerous or abusive instructions.'
lock = threading.Lock()

class Message(BaseModel):
    model_config = ConfigDict(extra='forbid')
    role: Literal['system','user','assistant']
    content: str = Field(min_length=1,max_length=4000)

class ChatRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    model: Literal['igseek-origin-v5']
    stream: Literal[False] = False
    max_tokens: int = Field(default=512,ge=1,le=512)
    temperature: Literal[0] = 0
    messages: list[Message] = Field(min_length=2,max_length=16)

@asynccontextmanager
async def lifespan(app: FastAPI):
    import torch
    from transformers import AutoProcessor, AutoModelForImageTextToText, BitsAndBytesConfig
    from peft import PeftModel
    secret = os.environ.get('IGSEEK_ORIGIN_LAB_TOKEN','')
    if len(secret) < 24 or any(ch.isspace() for ch in secret):raise RuntimeError('Missing secure server bearer')
    if not torch.cuda.is_available():raise RuntimeError('A compatible GPU is required')
    with tempfile.TemporaryDirectory(prefix='origin-v5-') as tmp:
        directory = extract_verified_adapter(Path(os.environ['ORIGIN_V5_ARCHIVE']),Path(tmp)/'adapter')
        processor=AutoProcessor.from_pretrained(BASE_ID,revision=BASE_REVISION,trust_remote_code=False)
        base=AutoModelForImageTextToText.from_pretrained(BASE_ID,revision=BASE_REVISION,trust_remote_code=False,
            dtype=torch.float16,device_map={'':0},quantization_config=BitsAndBytesConfig(load_in_4bit=True,bnb_4bit_quant_type='nf4',bnb_4bit_use_double_quant=True,bnb_4bit_compute_dtype=torch.float16))
        model=PeftModel.from_pretrained(base,str(directory),is_trainable=False).eval()
        model.config.use_cache=True
        if list(model.active_adapters)!=['default']:raise RuntimeError('Unexpected active checkpoint')
        app.state.engine=(model,processor,torch);app.state.token=secret
        yield

app=FastAPI(lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)

@app.get('/health')
def health():
    return {'ok':True,'model':MODEL_ID,'checkpoint':ARCHIVE_SHA256}

@app.post('/v1/chat/completions')
def completion(req:ChatRequest,response:Response,authorization:str=Header(default=''),x_igseek_checkpoint:str=Header(default='')):
    if not hmac.compare_digest(authorization,'Bearer '+app.state.token):raise HTTPException(401,'Authentication required')
    if not hmac.compare_digest(x_igseek_checkpoint,ARCHIVE_SHA256):raise HTTPException(409,'Checkpoint mismatch')
    if req.messages[0].role!='system' or req.messages[0].content!=SYSTEM:raise HTTPException(400,'Invalid conversation')
    messages=req.messages[1:]
    if len(messages)%2!=1 or any(m.role!=('user' if i%2==0 else 'assistant') for i,m in enumerate(messages)) or sum(len(m.content) for m in messages)>16000:raise HTTPException(400,'Invalid conversation')
    if not lock.acquire(blocking=False):raise HTTPException(429,'Model is busy')
    try:
        model,processor,torch=app.state.engine
        inputs=processor.apply_chat_template([{'role':'system','content':SYSTEM},*[m.model_dump() for m in messages]],tokenize=True,add_generation_prompt=True,return_dict=True,return_tensors='pt',enable_thinking=False).to('cuda:0')
        n=inputs['input_ids'].shape[1]
        if n>8192:raise HTTPException(413,'Conversation exceeds experimental context')
        with torch.inference_mode():output=model.generate(**inputs,max_new_tokens=req.max_tokens,do_sample=False)
        new=output[0,n:];text=processor.decode(new,skip_special_tokens=True).strip()
        if not text or '<tool_call' in text or '<tool_response' in text:raise HTTPException(422,'No usable final text')
        response.headers['x-igseek-checkpoint']=ARCHIVE_SHA256
        response.headers['cache-control']='no-store'
        return {'model':MODEL_ID,'choices':[{'finish_reason':'length' if len(new)>=req.max_tokens else 'stop','message':{'role':'assistant','content':text}}]}
    finally:lock.release()
