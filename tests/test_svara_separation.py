"""Run: python -m unittest discover -s tests -p 'test_svara_separation.py'"""
import importlib.util
from pathlib import Path
import unittest
import numpy as np

spec=importlib.util.spec_from_file_location("separate_svara",Path(__file__).resolve().parents[1]/"tools"/"separate-svara.py")
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class SeparationTest(unittest.TestCase):
    def test_two_distinct_modulated_tones(self):
        fs=22050;t=np.arange(fs*3)/fs
        fv=lambda t:180+25*np.sin(2*np.pi*t)
        fsit=lambda t:360+45*np.sin(2*np.pi*.7*t)
        v=.2*np.sin(2*np.pi*np.cumsum(fv(t))/fs)
        s=.18*np.sin(2*np.pi*np.cumsum(fsit(t))/fs)
        def guide(fn):
            return {"notes":[{"startSeconds":0,"durationSeconds":3,"pitchCurve":[{"at":float(a),"hz":float(fn(a*3))} for a in np.linspace(0,1,121)]}]}
        stems,_=module.separate(v+s,fs,guide(fv),guide(fsit))
        self.assertLess(np.max(np.abs(v+s-sum(stems))),1e-6)
        self.assertGreater(np.corrcoef(stems[0],v)[0,1],.75)
        self.assertGreater(np.corrcoef(stems[1],s)[0,1],.75)
        self.assertLess(abs(np.corrcoef(stems[0],s)[0,1]),.1)
        self.assertLess(abs(np.corrcoef(stems[1],v)[0,1]),.1)

    def test_invalid_inputs(self):
        for x in [np.zeros((100,2)),np.zeros(100),np.full(22050,np.nan)]:
            with self.assertRaises(ValueError):module.separate(x,22050,{},{})

if __name__=="__main__":unittest.main()
