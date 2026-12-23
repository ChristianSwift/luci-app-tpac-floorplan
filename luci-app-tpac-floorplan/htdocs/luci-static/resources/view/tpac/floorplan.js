'use strict';
'require view';
'require rpc';
'require tpac_ui as cards';
'require tpac_i18n as tr';

function endpoint(method, params) {
	var call = rpc.declare({ object:'tpac', method:method, params:params || [], expect:{} });
	return function() {
		return call.apply(null, arguments).then(function (data) {
			if (!data || !data.ok) throw Error(tr.error(data || {}, _('Request failed')));
			return data;
		});
	};
}
var inventory = endpoint('floorplans');

return view.extend({
	load:function () {
		var src = new URL(L.resource('tpac_floorplan/app.js'), document.baseURI);
		return Promise.all([
			import(src.href),
			inventory().catch(function () { return {}; })
		]);
	},
	render:function (data) {
		var root = cards.root('floorplan'), host = E('div',{'class':'tp-wireless-planner'});
		root.append(E('a',{'class':'tp-link',href:L.url('admin','services','tpac','profiles')+'#tuning'},[_('Radio optimization'),cards.icon('arrow')]),host);
		data[0].mount(host, {
			translate:function (text) { return _(text); },
			username:document.getElementById('view')?.dataset.tpacOwner || null,
			writable:L.hasViewPermission() === true,
			initial:data[1], inventory:inventory, image:cards.productImage,
			read:endpoint('floorplan_read',['id']),
			update:endpoint('floorplan_update',['id','revision','value','remove']),
			preview:endpoint('floorplan_preview',['id','revision']),
			tuning:L.url('admin','services','tpac','profiles'),
			jobs:L.url('admin','services','tpac','logs')+'#tasks'
		});
		return root;
	},
	handleSave:null,handleSaveApply:null,handleReset:null
});
