function p = c2_params(kind, qOn)
%C2_PARAMS Frozen D1 / F3-057 / PTPP parameter records (exploratory only).
if nargin < 2, qOn = NaN; end
p = sc_params('v1');
switch kind
  case 'official'
    p.alphaTenths = 800; p.rhoTenths = 160;
    return;
  case 'v1'
    return;
  case {'D1','PTPP'}
    p.version = 'v02-c2-D1-frozen';
    p.xHi = 0.35; p.rhoDecoupled = true; p.rhoStartU = 0.78; p.rhoGainTenths = 70;
    if strcmp(kind,'PTPP'), p.version = 'v02-c2-PTPP-semanticX'; end
  case 'F3-057'
    p.version = 'v02-f3-combined';
    p.xHi = 0.35; p.rhoDecoupled = true; p.rhoStartU = 0.78; p.rhoGainTenths = 70;
    g = struct('enabled', true, 'mode', 'pause_alpha', 'window', 16, ...
      'onDensity', 0.012, 'offDensity', 0.006, 'latch', false, ...
      'ringCalls', zeros(1,16), 'ringSummaries', zeros(1,16), 'pos', 1, 'filled', 0);
    p.guard = g;
  otherwise
    error('c2:unknownParams','unknown kind %s',kind);
end
p.ptppQOn = qOn;
end
