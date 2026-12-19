function cands = sc_build_candidates()
%SC_BUILD_CANDIDATES Finite exploratory grids for F1/F2/F3 under A-07.
% Counts: F1=216, F2=120, F3=2*120=240; total 576 <= locked budget 600.
cands = {};
% F1: rho decoupling only, varying anchors, response and upward deadband.
n = 0;
for xLo = [0.03 0.05 0.07]
  for xHi = [0.34 0.40 0.46]
    for rs = [0.60 0.72 0.82]
      for gain = [60 75 90 100]
        for du = [5 10]
          n = n + 1; p = sc_params('v1'); p.version = 'v02-f1-rho-decouple';
          p.xLo = xLo; p.xHi = xHi; p.rhoDecoupled = true; p.rhoStartU = rs;
          p.rhoGainTenths = gain; p.deltaUpTenths = du;
          cands{end+1,1} = struct('id', sprintf('F1-%03d', n), 'family', 'F1', 'p', p, 'fingerprint', sc_fingerprint(p)); %#ok<AGROW>
        end
      end
    end
  end
end
% F2: summary-density guard only, underlying mapping fixed to v1.
guardDefs = local_guard_defs();
for i = 1:numel(guardDefs)
  p = sc_params('v1'); p.version = 'v02-f2-summary-guard'; p.guard = guardDefs{i};
  cands{end+1,1} = struct('id', sprintf('F2-%03d', i), 'family', 'F2', 'p', p, 'fingerprint', sc_fingerprint(p)); %#ok<AGROW>
end
% F3: two preselected decoupled responses crossed with all 120 guard settings.
decDefs = {struct('xHi',0.35,'rs',0.78,'gain',70), struct('xHi',0.34,'rs',0.78,'gain',80)};
n = 0;
for di = 1:numel(decDefs)
  d = decDefs{di};
  for gi = 1:numel(guardDefs)
    n = n + 1; p = sc_params('v1'); p.version = 'v02-f3-combined';
    p.xHi = d.xHi; p.rhoDecoupled = true; p.rhoStartU = d.rs; p.rhoGainTenths = d.gain;
    p.guard = guardDefs{gi};
    cands{end+1,1} = struct('id', sprintf('F3-%03d', n), 'family', 'F3', 'p', p, 'fingerprint', sc_fingerprint(p)); %#ok<AGROW>
  end
end
end

function defs = local_guard_defs()
defs = {};
modes = {'pause_both','pause_alpha','pause_rho'};
for mi = 1:numel(modes)
  for w = [4 8 16 32 64]
    for on = [0.012 0.016 0.020 0.025]
      for ratio = [0.5 0.75]
        g = struct('enabled', true, 'mode', modes{mi}, 'window', w, ...
          'onDensity', on, 'offDensity', on * ratio, 'latch', false, ...
          'ringCalls', zeros(1,w), 'ringSummaries', zeros(1,w), 'pos', 1, 'filled', 0);
        defs{end+1,1} = g; %#ok<AGROW>
      end
    end
  end
end
end
