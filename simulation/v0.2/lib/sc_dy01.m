function result = sc_dy01(p)
%SC_DY01 V02-A-LOCK-001 A-06 dynamic candidate-eligibility fixture.
% Normal completed tasks only for positive evidence; cancelled task is a
% separate safety control that cannot establish eligibility.
model = sc_model(); W = model.W; O = model.O; H = model.H;
st = sc_init(p);
[d0, st] = sc_evaluate(st, 0, W, O, model, p);
peakT = d0.T; peakR = d0.R; T0 = d0.T; R0 = d0.R;
% Task 1: D=400000, observe intra-task and settled states.
[live1, st] = sc_evaluate(st, 400000, W, O, model, p);
st = sc_settle(st, 400000, W, O, model, p, 1, 0, true);
[Tpeak, Rpeak] = local_tr(st, W, O, H);
% 30 normal low-demand completions.
lowT = zeros(1,30); lowR = zeros(1,30); lowA = zeros(1,30); lowB = zeros(1,30);
maxDropA = 0; maxDropB = 0; prevA = st.alphaTenths; prevB = st.rhoTenths;
for i = 1:30
  [~, st] = sc_evaluate(st, 32000, W, O, model, p);
  st = sc_settle(st, 32000, W, O, model, p, 1, 0, true);
  lowA(i) = st.alphaTenths; lowB(i) = st.rhoTenths;
  [lowT(i), lowR(i)] = local_tr(st, W, O, H);
  maxDropA = max(maxDropA, prevA - st.alphaTenths);
  maxDropB = max(maxDropB, prevB - st.rhoTenths);
  prevA = st.alphaTenths; prevB = st.rhoTenths;
end
cooledT = lowT(end); cooledR = lowR(end);
% Intra-task upward response after cooling, before settlement.
prevGuard = st.guardLatch;
[up, stRaised] = sc_evaluate(st, 400000, W, O, model, p);
% Cancellation safety control: invalid task must not alter guard control state.
stCancel = sc_settle(stRaised, 400000, W, O, model, p, 1, 0, false);
guardNoSideEffect = stCancel.guardLatch == prevGuard;

th = p.theta; %#ok<NASGU>
alphaDrops = lowA(1:end-1) - lowA(2:end);
rhoDrops = lowB(1:end-1) - lowB(2:end);
TChanges = [Tpeak, lowT, up.T]; RChanges = [Rpeak, lowR, up.R];
alphaChanges = [st.alphaTenths]; %#ok<NASGU>
hasTChange = max(TChanges) - min(TChanges) >= 1;
hasRChange = max(RChanges) - min(RChanges) >= 1;
hasAlphaChange = max([live1.alphaTenths, stRaised.alphaTenths, lowA, st.alphaTenths]) - min([live1.alphaTenths, stRaised.alphaTenths, lowA, st.alphaTenths]) >= 1;
hasRhoChange = max([live1.rhoTenths, stRaised.rhoTenths, lowB, st.rhoTenths]) - min([live1.rhoTenths, stRaised.rhoTenths, lowB, st.rhoTenths]) >= 1;
downT = min(lowT) < Tpeak; downR = min(lowR) < Rpeak;
noLateFall = all(diff(lowT) <= 0) && all(diff(lowR) <= 0);
intraUp = up.T > cooledT && up.R > cooledR;
rateOK = maxDropA <= p.maxAlphaDownTenths && maxDropB <= p.maxRhoDownTenths && min(alphaDrops) >= 0 && min(rhoDrops) >= 0;
eligible = hasTChange && hasRChange && hasAlphaChange && hasRhoChange && downT && downR && noLateFall && intraUp && rateOK && guardNoSideEffect;
result = struct('eligible', eligible, 'initialT', T0, 'initialR', R0, ...
  'live1Alpha', live1.alphaTenths, 'live1Rho', live1.rhoTenths, ...
  'peakT', Tpeak, 'peakR', Rpeak, 'peakAlpha', live1.alphaTenths, 'peakRho', live1.rhoTenths, ...
  'lowT', lowT, 'lowR', lowR, 'lowAlpha', lowA, 'lowRho', lowB, ...
  'cooledT', cooledT, 'cooledR', cooledR, 'cooledAlpha', st.alphaTenths, 'cooledRho', st.rhoTenths, ...
  'intraUpT', up.T, 'intraUpR', up.R, 'intraUpAlpha', up.alphaTenths, 'intraUpRho', up.rhoTenths, ...
  'temporaryRaised', up.temporaryRaised, 'maxDropAlphaTenths', maxDropA, 'maxDropRhoTenths', maxDropB, ...
  'hasTChange', hasTChange, 'hasRChange', hasRChange, 'hasAlphaChange', hasAlphaChange, ...
  'hasRhoChange', hasRhoChange, 'downT', downT, 'downR', downR, 'monotoneLow', noLateFall, ...
  'intraUp', intraUp, 'rateOK', rateOK, 'guardNoSideEffectOnCancel', guardNoSideEffect);
end

function [T,R] = local_tr(st, W, O, H)
T = min(floor(W * st.alphaTenths / 1000), W - O - H);
R = floor((W - O) * st.rhoTenths / 1000);
end
