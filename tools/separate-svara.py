"""Local pitch-guided separation of two melodic sources plus an ambiguous residual.
Requires numpy and scipy. No pretrained model or network. Inputs remain private.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy import signal, ndimage
from scipy.io import wavfile

def load_score(path):
    path=Path(path)
    if path.stat().st_size>1_000_000: raise ValueError("Guide exceeds 1 MB")
    data=json.loads(path.read_text())
    if data.get("format")!="svara-chimera-score" or data.get("version")!=1: raise ValueError("Not a Chimera score")
    notes=data.get("notes",[])
    if len(notes)>1500: raise ValueError("Too many notes")
    count=0
    for n in notes:
        points=n.get("pitchCurve",[]);count+=len(points)
        if len(points)>512 or count>2400: raise ValueError("Too many pitch points")
        a=n["startSeconds"];d=n["durationSeconds"]
        if not np.isfinite(a) or not np.isfinite(d) or a<0 or d<=0: raise ValueError("Invalid note time")
        last=-1
        for p in points:
            t=p["at"];f=p["hz"]
            if not np.isfinite(t) or not np.isfinite(f) or not last<t<=1 or t<0 or not 40<=f<=1200: raise ValueError("Invalid pitch sample")
            last=t
    return data

def read_curve(data,t):
    out=np.zeros(len(t))
    for n in data["notes"]:
        p=n.get("pitchCurve",[])
        if len(p)<2: continue
        a=n["startSeconds"];d=n["durationSeconds"]
        ts=a+d*np.array([x["at"] for x in p]);hz=np.array([x["hz"] for x in p])
        m=(t>=ts[0])&(t<=ts[-1]+.0125)
        out[m]=np.interp(t[m],ts,hz)
    return out

def salience(mag,f,t,data):
    norm=mag/(ndimage.gaussian_filter1d(mag,5,axis=0)+1e-8)
    norm=np.clip(norm,0,5);bins=np.arange(len(t));df=f[1];rows=[]
    for scale in [.5,1,2]:
        for offset in np.arange(-.4,.401,.025):
            p=read_curve(data,t+offset)*scale;valid=p>0
            if not np.any(valid): continue
            score=np.zeros(len(t));weight=0.
            for k in range(1,9):
                w=1/np.sqrt(k);idx=np.clip(np.rint(p*k/df).astype(int),0,len(f)-1)
                score+=w*norm[idx,bins];weight+=w
            rows.append((float(np.mean(score[valid])/weight),scale,float(offset)))
    return sorted(rows,reverse=True)

def harmonic_mask(f,p):
    h=np.zeros((len(f),len(p)),np.float32);df=f[1];active=p>0;p=np.maximum(p,1)
    for k in range(1,31):
        center=p*k;width=np.maximum(1.45*df,center*.012)
        val=np.exp(-.5*((f[:,None]-center[None,:])/width[None,:])**2)
        h=np.maximum(h,val.astype(np.float32)*active[None,:])
    return h

def separate(x,fs,voice,sitar):
    if x.ndim!=1 or not 8000<=fs<=48000 or not .5<=len(x)/fs<=60 or not np.isfinite(x).all():
        raise ValueError("Use finite mono audio, 8–48 kHz, 0.5–60 seconds; split longer recordings")
    nfft=4096 if fs>=32000 else 2048;hop=nfft//16
    f,t,z=signal.stft(x,fs=fs,nperseg=nfft,noverlap=nfft-hop,boundary="zeros",padded=True)
    mag=np.abs(z);a=salience(mag,f,t,voice);b=salience(mag,f,t,sitar)
    if not a or not b: raise ValueError("Both guides require overlapping timed pitch curves")
    _,vs,vo=a[0];_,ss,so=b[0]
    pv=read_curve(voice,t+vo)*vs;ps=read_curve(sitar,t+so)*ss
    v=harmonic_mask(f,pv);s=harmonic_mask(f,ps)
    common=np.minimum(v,s)
    v=np.maximum(0,v-common*.85)**2;s=np.maximum(0,s-common*.85)**2
    residual=.12+common**2;total=v+s+residual
    stems=[]
    for m in [v/total,s/total,residual/total]:
        _,y=signal.istft(z*m,fs=fs,nperseg=nfft,noverlap=nfft-hop,boundary=True)
        stems.append(y[:len(x)])
    return stems,dict(voice_scale=vs,voice_offset=vo,sitar_scale=ss,sitar_offset=so,voice_salience=a[0][0],sitar_salience=b[0][0])

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    for key in ["wav","voice_score","sitar_score","output_dir"]:ap.add_argument(key)
    args=ap.parse_args()
    if Path(args.wav).stat().st_size>30_000_000: raise ValueError("Input exceeds 30 MB")
    fs,x=wavfile.read(args.wav)
    if x.ndim!=1: raise ValueError("Convert to mono WAV first")
    if x.dtype.kind=="u": x=(x.astype(np.float64)-128)/128
    elif x.dtype.kind=="i": x=x.astype(np.float64)/(-np.iinfo(x.dtype).min)
    else:x=x.astype(np.float64)
    stems,meta=separate(x,fs,load_score(args.voice_score),load_score(args.sitar_score))
    out=Path(args.output_dir);out.mkdir(exist_ok=True,parents=True)
    labels=["vocal","sitar","residual"]
    for label,y in zip(labels,stems):wavfile.write(out/(label+".wav"),fs,y.astype(np.float32))
    meta["reconstruction_max_error"]=float(np.max(np.abs(x-sum(stems))))
    meta["input_rms"]=float(np.sqrt(np.mean(x*x)))
    meta["stem_rms"]={label:float(np.sqrt(np.mean(y*y))) for label,y in zip(labels,stems)}
    (out/"report.json").write_text(json.dumps(meta,indent=2)+"\n")
    print(json.dumps(meta,indent=2))

if __name__=="__main__":main()
