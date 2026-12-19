function [alpha, rho] = sc_quantized(D, W, p)
%SC_QUANTIZED Integer-tenths target mapping for v1 or an exploratory candidate.
x = D / W;
s = min(1, max(0, (x - p.xLo) / (p.xHi - p.xLo)));
u = s * s * (3 - 2 * s);
alpha = 400 + round(300 * u);
if p.rhoDecoupled
  z = min(1, max(0, (u - p.rhoStartU) / (1 - p.rhoStartU)));
  rho = 100 + round(p.rhoGainTenths * (z * z * (3 - 2 * z)));
else
  rho = 100 + round(100 * u);
end
end
