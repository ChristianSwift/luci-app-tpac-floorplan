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
var username = rpc.declare({ object:'session', method:'get', params:['keys'], expect:{values:{}} });

return view.extend({
	load:function () {
		var src = new URL(L.resource('tpac_floorplan/app.js'), document.baseURI);
		return Promise.all([
			import(src.href),
			inventory().catch(function () { return {}; }),
			username(['username']).catch(function () { return {}; })
		]);
	},
	render:function (data) {
		var root = cards.root('floorplan'), host = E('div',{'class':'tp-wireless-planner'});
		root.appendChild(host);
		data[0].mount(host, {
			translate:function (text) { return _(text); },
			username:data[2].username || L.env.username || null,
			writable:L.hasViewPermission() === true,
			initial:data[1], inventory:inventory, image:cards.productImage,
			read:endpoint('floorplan_read',['id']),
			update:endpoint('floorplan_update',['id','revision','value','remove']),
			preview:endpoint('floorplan_preview',['id','revision']),
			tuning:L.url('admin','services','tpac','tuning'),
			jobs:L.url('admin','services','tpac','jobs')
		});
		return root;
	},
	handleSave:null,handleSaveApply:null,handleReset:null
});
