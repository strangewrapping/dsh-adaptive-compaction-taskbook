function [tasks2, model2] = sc_apply_perturb(tasks, model0, pId)
%SC_APPLY_PERTURB Apply one frozen P01..P08 guardrail perturbation.
tasks2 = tasks; model2 = model0;
switch pId
  case 'P01'
  case 'P02', model2.carryWeight = 0.8;
  case 'P03', model2.carryWeight = 1.2;
  case 'P04', model2.summaryWeight = 0.8;
  case 'P05', model2.summaryWeight = 1.2;
  case 'P06'
    for i = 1:numel(tasks2), tasks2(i).D = max(1000, round(tasks2(i).D * 0.75)); end
  case 'P07'
    for i = 1:numel(tasks2), tasks2(i).D = max(1000, round(tasks2(i).D * 1.25)); end
  case 'P08', tasks2 = tasks2(end:-1:1);
  otherwise, error('sc:unknownPerturb', 'unknown perturbation %s', pId);
end
end
