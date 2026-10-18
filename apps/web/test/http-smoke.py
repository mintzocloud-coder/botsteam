"""Run after npm run build. Launches a short-lived non-production HTTP server."""
import subprocess, time, urllib.request, json
p = subprocess.Popen(['npm', 'run', 'start', '--', '--hostname', '127.0.0.1', '--port', '3116'], stdout=subprocess.DEVNULL)
try:
    for attempt in range(50):
        try:
            html = urllib.request.urlopen('http://127.0.0.1:3116').read().decode()
            break
        except OSError:
            time.sleep(.2)
    else:
        raise RuntimeError('Server did not become ready')
    assert html.count('<section') == 9
    req = urllib.request.Request('http://127.0.0.1:3116/api/demo', data=json.dumps({'message': 'Review goals'}).encode(), headers={'content-type': 'application/json'})
    data = json.load(urllib.request.urlopen(req))
    assert data['mode'] == 'fixture' and data['status'] == 'draft'
    print('HTTP smoke passed: nine homepage sections; fixture-only request boundary')
finally:
    p.terminate()
    p.wait()
