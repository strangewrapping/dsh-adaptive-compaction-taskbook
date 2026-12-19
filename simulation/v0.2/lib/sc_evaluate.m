function [dec, st] = sc_evaluate(st, g, W, O, model, p)
%SC_EVALUATE Pure pre-step evaluation; no guard state is changed here.
basis = sprintf('route|%d|%d|%d', W, O, model.H);
[histA, histR, priorDemand, coldStart] = local_history(st, W, p);
if ~strcmp(st.basis, basis)
  st.alphaTenths = histA; st.rhoTenths = histR; st.temp = false;
end
candA = histA; candR = histR;
if st.eligibleCount > 0
  meanD = st.eligibleSum / st.eligibleCount;
  if g > meanD, [candA, candR] = sc_quantized(g, W, p); end
elseif coldStart
  if g > priorDemand, [candA, candR] = sc_quantized(g, W, p); end
elseif g > 0
  [candA, candR] = sc_quantized(g, W, p);
end
if candA >= st.alphaTenths + p.deltaUpTenths
  st.alphaTenths = candA; st.temp = true;
end
if candR >= st.rhoTenths + p.deltaUpTenths
  st.rhoTenths = candR; st.temp = true;
end
st.basis = basis;
T = min(floor(W * st.alphaTenths / 1000), W - O - model.H);
R = floor((W - O) * st.rhoTenths / 1000);
fallback = (W - O - model.H < 0.40 * W) || (T <= R);
dec = struct('status', 'adaptive', 'T', T, 'R', R, 'fallback', fallback, ...
  'alphaTenths', st.alphaTenths, 'rhoTenths', st.rhoTenths, ...
  'temporaryRaised', st.temp, 'coldStart', coldStart);
end

function [histA, histR, priorDemand, coldStart] = local_history(st, W, p)
priorDemand = ((p.xLo + p.xHi) / 2) * W;
if st.eligibleCount > 0
  [histA, histR] = sc_quantized(st.eligibleSum / st.eligibleCount, W, p);
  coldStart = false;
elseif st.validCount < p.warmupTasks
  histA = 550; histR = 150; coldStart = true;
else
  histA = 400; histR = 100; coldStart = false;
end
end
