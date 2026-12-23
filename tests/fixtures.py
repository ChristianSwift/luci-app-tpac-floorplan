"""Create miniature archives without committing proprietary projects or images."""
import io
import json
import sys
import zipfile

mode = sys.argv[1]
page = dict(pageId='P', pageName='一楼', envType=0, scale=0.05, imageId='a', apdata=[
    dict(model='TL-AP1308GI-PoE', height=2.25, x=100, y=90, currentInstallType=2, theta=90,
         power2=18, power5=20, channel2='6', channel5='44', support5=True, apId='00:01:02:03:04:05')],
    obstacledata=[dict(points=[0,0,200,100,200,0], thickness=120, twoWeaken=4, fiveWeaken=7)])
second = dict(pageId='P' if mode=='duplicate' else 'B', envType=2, pageName='阁楼', scale=0)
buf = io.BytesIO()
with zipfile.ZipFile(buf,'w',compression=zipfile.ZIP_STORED if mode=='stored' else zipfile.ZIP_DEFLATED) as out:
    out.writestr('project.json', json.dumps(dict(projectName='测试住宅')))
    out.writestr('projectstructure.json', json.dumps(dict(subPages=[dict(pageId='P'),dict(pageId='B')])))
    out.writestr('projectdata.json', '' if mode=='empty' else json.dumps([page,second]))
    if mode=='path':
        out.writestr('images/../../index.html','bad')
    if mode=='external':
        out.writestr('https://example.invalid/a.png','bad')
sys.stdout.buffer.write(buf.getvalue())
