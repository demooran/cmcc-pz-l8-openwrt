'use strict';
'require view';
'require dom';
'require poll';
'require fs';
'require ui';
'require rpc';
'require uci';
'require form';
'require network';
'require firewall';
'require tools.widgets as widgets';


/*
document.querySelector('head').appendChild(E('link', {
	rel: 'stylesheet',
	type: 'text/css',
	href: L.resource('view/speedahmed/speed.css')
}));
*/
return view.extend({
	load: function() {
		return Promise.all([
			uci.changes(),
			uci.load('network'),
			uci.load('wireless'),
			uci.load('wizard'),
			uci.load('system'),
			uci.load('watchcat')
		]);
	},

	render: function(data) {
		var m, s, o;
		var maskChoices = [
			'255.255.255.0',
			'255.255.0.0',
			'255.0.0.0'
		];

		function firstValue(value) {
			if (Array.isArray(value))
				return value[0] || '';

			return value || '';
		}

		function prefixToNetmask(prefix) {
			var bits = parseInt(prefix, 10);

			if (isNaN(bits) || bits < 0 || bits > 32)
				return '255.255.255.0';

			return [24, 16, 8, 0].map(function(shift) {
				var octetBits = Math.max(0, Math.min(8, bits - shift));
				return octetBits ? 256 - Math.pow(2, 8 - octetBits) : 0;
			}).join('.');
		}

		function parseLanAddress() {
			var wizardIpaddr = firstValue(uci.get('wizard', 'default', 'lan_ipaddr'));
			var rawIpaddr = firstValue(uci.get('network', 'lan', 'ipaddr')) || wizardIpaddr || '192.168.1.1';
			var parts = rawIpaddr.split('/');
			var prefix = parts[1] || '';
			var netmask = firstValue(uci.get('network', 'lan', 'netmask')) || firstValue(uci.get('wizard', 'default', 'lan_netmask'));

			if (!netmask && prefix)
				netmask = prefixToNetmask(prefix);

			if (maskChoices.indexOf(netmask) === -1)
				netmask = '255.255.255.0';

			return {
				ipaddr: parts[0] || rawIpaddr,
				netmask: netmask
			};
		}

		var lanConfig = parseLanAddress();
		var has_wifi = uci.sections('wireless', 'wifi-device').length > 0;

		m = new form.Map('wizard', _('الإعدادات السريعة'), _(''));
		
		s = m.section(form.NamedSection, 'default', 'wizard');
		s.addremove = false;
// start tab 
		if (has_wifi) {
			s.tab('wifisetup', _('واي فاي'), _(''));
		}
		s.tab('lansetup', _('ip و vlan'));
		s.tab('password', _('الاسم وكلمة المرور'));
		s.tab('reboot', _('اعادة التشغيل'));
		s.tab('wan', _('تفعيل البرودباند (pppoe)'));
		s.tab('btn_reset', _('زر الفرمتة '));
		// end tabs

		if (has_wifi) {
		o = s.taboption("wifisetup", form.ListValue, "wifi_mode", _("الوضع"));
			o.value("", _("اكسس"));
			o.value("wds_tx", _("WDS مرسل"));
			o.value("wds_rx", _("WDS مستقبل"));
			o.value("mesh_tx", _("Mesh"));
			o.default = "";
			o.poll = true;
			//o.cfgvalue = function(section_id){ return uci.get('wireless', '@wifi-iface[0]', 'mode') || ''; };
		o = s.taboption('wifisetup', form.Value, 'wifi_ssid',_('<abbr title="Extended Service Set Identifier">اسم الشبكة</abbr>'),_(''));
	

			//o = s.option(form.Value, 'wifi_ssid', _('<abbr title="Extended Service Set Identifier">اسم الشبكة</abbr>'),_('للمستخدمين'));
			o.datatype = 'maxlength(32)';
			o.poll = true;
			o.cfgvalue = function(section_id) {
				return uci.get('wireless', '@wifi-iface[0]', 'ssid') || '';
			};
/*
			o = s.taboption("wifisetup", form.Value, "wifi_key", _("كلمة المرور (اتركها فارغة إذا كنت تريد بدون كلمة مرور)"));
			o.datatype = 'wpakey';
			o.password = true;
			o.poll = true;
			o.cfgvalue = function(section_id) {
				return uci.get('wireless', '@wifi-iface[0]', 'key') || '';
			};
*/

			var callFreqList = rpc.declare({
				object: 'iwinfo',
				method: 'freqlist',
				params: ['device'],
				expect: { results: [] }
			});

			var callTxPowerList = rpc.declare({
				object: 'iwinfo',
				method: 'txpowerlist',
				params: ['device'],
				expect: { results: [] }
			});

			var radios = uci.sections('wireless', 'wifi-device').map(function(dev) {
				return dev['.name'];
			});

			if (!radios.length) {
				return m.render();
			}

			var x = 0;
			radios.forEach(function(radio) {
				Promise.all([callFreqList(radio), callTxPowerList(radio)]).then(function(res) {
					var freqlist = res[0] || [];
					var txpowers = res[1] || [];

					var ccc = uci.get('wireless', radio, 'channel') || 'auto';
					var ttt = uci.get('wireless', radio, 'txpower') || 'default';

					var band2g = [];
					var band5g = [];
					var bandType = uci.get('wireless', radio, 'band') || 'default';
					

					freqlist.forEach(function(freq) {
						if (freq.band == 2)
							band2g.push([freq.channel, '%d (%d MHz)'.format(freq.channel, freq.mhz)]);
						else if (freq.band == 5)
							band5g.push([freq.channel, '%d (%d MHz)'.format(freq.channel, freq.mhz)]);
					});

					if (band2g.length) {
						o = s.taboption('wifisetup', form.ListValue, 'ch2g', _('اخترالقناة لتردد [2g]'));
						o.value('auto',_('Auto'));
						band2g.forEach(function(c) { o.value(c[0], c[1]); });
						o.poll = true;
						o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'channel') || 'auto'; };
					}
	
					if (band5g.length) {
						o = s.taboption('wifisetup', form.ListValue, 'ch5g', _('اخترالقناة لتردد [5g]'));
						o.value('auto',_('Auto'));
						band5g.forEach(function(c) { o.value(c[0], c[1]); });
						o.poll = true;
						o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'channel') || 'auto'; };
					}
	
					var power2g = [];
					var power5g = [];
					
					if (band5g.length) {
						txpowers.forEach(function(p) { if (p.dbm) power5g.push([p.dbm, p.dbm + ' dBm']); });
					}
					if (band2g.length) {
						txpowers.forEach(function(p) { if (p.dbm) power2g.push([p.dbm, p.dbm + ' dBm']); });
					}
					if(bandType == "2g"){
						if ((power2g.length && x==0) || (ttt == 'default' && x==0)) {
							x++;
							o = s.taboption('wifisetup', form.ListValue, 'pwr2g', _('اختر قوة البث لتردد [2g]'));
							o.value('default',_('Default'));
							power2g.forEach(function(p){ o.value(p[0], p[1]); });
							o.poll = true;
							o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'txpower') || 'default'; };
						}
					}
					if(bandType == "5g"){
						if (power5g.length || ttt == 'default') {
							o = s.taboption('wifisetup', form.ListValue, 'pwr5g', _('اختر قوة البث لتردد [5g]'));
							o.value('default',_('Default'));
							power5g.forEach(function(p){ o.value(p[0], p[1]); });
							o.poll = true;
							o.cfgvalue = function(section_id){ return uci.get('wireless',radio,'txpower') || 'default'; };
						}
					}
				}).catch(function(err) {
					ui.addNotification(null, E('p', {}, _('خطأ أثناء جلب القنوات أو الطاقة للراديو: ') + radio));
					console.error(err);
				});
			});

			
			o = s.taboption("wifisetup", form.Value, "special_ssid", _("اسم بث المش "),_("(5g) mesh عبر "));
			o.depends({ wifi_mode: "mesh_tx" });
			o.depends({ wifi_mode: "mesh_rx" });
			
			
			o = s.taboption("wifisetup", form.Value, "special_ssid_wds_tx", _("اسم بث المرسل wds"),_("(5g) wds عبر"));
			o.depends({ wifi_mode: "wds_tx" });
			o = s.taboption("wifisetup", form.Value, "special_ssid_wds_rx", _("اسم بث المستقبل wds "),_("(5g) wds عبر "));
			o.depends({ wifi_mode: "wds_rx" });
			//o.poll = true;
			//o.cfgvalue = function(section_id){ return uci.get('wireless', '@wifi-iface[0]', 'ssid') || ''; };

			o = s.taboption("wifisetup", form.Value, "special_key", _("كلمة مرور البث"),_("اتركها فارغة إذا كنت تريد بدون كلمة مرور"));
			o.datatype = 'wpakey';
			o.password = true;
			o.depends({ wifi_mode: "mesh_tx" });
			o.depends({ wifi_mode: "mesh_rx" });
			o.depends({ wifi_mode: "wds_tx" });
			o.depends({ wifi_mode: "wds_rx" });
			//o.poll = true;
		}

o = s.taboption('lansetup', form.Value, 'lan_ipaddr', _('IP'), _('بعد تغيير الايبي والحفظ قم بالدخول بالايبي الجديد'));
		o.datatype = 'ip4addr';
		o.cfgvalue = function(section_id) {
			return lanConfig.ipaddr;
		};

		o = s.taboption('lansetup', form.Value, 'lan_netmask', _('netmask'));
		o.datatype = 'ip4addr';
		o.value('255.255.255.0');
		o.value('255.255.0.0');
		o.value('255.0.0.0');
		o.cfgvalue = function(section_id) {
			return lanConfig.netmask;
		};

		o = s.taboption("lansetup", form.Flag, "isVlan", _('إضافة فيلان'));
		o.rmempty = true;
		o.default = false;
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('wizard', 'default', 'isVlan') || 0; };

		o = s.taboption("lansetup", form.Value, "vlan_id", _('ID'));
		o.depends('isVlan', '1');
		o.datatype = 'range(1, 4094)';
		o.rmempty = true;
		//o.poll = true;
		//o.cfgvalue = function(section_id){ return uci.get('wizard', 'default', 'vlan_id') || ''; };
		
		o = s.taboption("lansetup", form.Flag, "wan_lan", _('اضافة منفذ (wan) الى البردج ') , _('عند تفعيل هذا الخيار سيتم استخدام كل المنافذ ك سويتش'));
		o.rmempty = true;
		o.depends('isppp', '0');
		o.default = false;
		
		o = s.taboption('password', form.Value, 'host_name', _('<abbr title="Device Name">اسم الجهاز</abbr>'));
		o.datatype = 'maxlength(32)';
		o.poll = true;
		o.cfgvalue = function(section_id){ return uci.get('wizard', 'default', 'host_name') || ''; };

		o = s.taboption("password", form.Value, 'password_new', _('كلمة المرور '));
		o.optional = true;
		o.password = true;
		o.poll = true;
		o.cfgvalue = function(section_id){ return ''; };

		var pw_confirm = s.taboption("password", form.Value, 'password_new_con', _('تأكيد كلمة المرور'));
		pw_confirm.password = true;
		pw_confirm.optional = true;
		pw_confirm.validate = function(section_id, value){
			var el = document.querySelector('input[id$="widget.cbid.wizard.default.password_new"]');
			if (el && value !== el.value) return _('كلمة المرور غير متطابقة');
			return true;
		};
		pw_confirm.poll = true;
		pw_confirm.cfgvalue = function(section_id){ return ''; };
		

		o = s.taboption('wan', form.Flag, 'isppp', _('تفعيل PPPoE'), _('عند التفعيل سيتم تشغيل Dhcp تلقائيا'));
		o.default = '0';

		o = s.taboption('wan',form.Value, 'wan_pppoe_user', _('اسم المستخدم'));
		o.placeholder = 'user@isp';
		o.depends('isppp', '1');

		o = s.taboption('wan',form.Value, 'wan_pppoe_pass', _('كلمة المرور'));
		o.password = true;
		o.placeholder = '••••••••';
		o.depends('isppp', '1');
		
		o = s.taboption('btn_reset', form.Flag, 'btn_reset_enable', _('تعطيل زر الفرمتة'));
                o.default = '0';                                              
                o.rmempty = true; 
/*
		o = s_pppoe.option(form.Value, 'pppoe_service', _('الخدمة (Service Name)'));
		o.placeholder = _('اختياري');
		o.depends('isppp', '1');

		o = s_pppoe.option(form.Flag, 'dhcp_enable', _('تفعيل dhcp'));
o.cfgvalue= '1';
	o.depends('isppp', '1');
		

		o = s.taboption('wan',form.Value, 'pppoe_mtu', _('MTU'));
		o.datatype = 'and(uinteger,range(1280,1492))';
		o.default = '1492';
		o.depends('isppp', '1');

*/
		

		var p = uci.get('watchcat', '@watchcat[0]', 'period') || '';
		var isEnabled = p !== '' ? '1' : '0';

		o = s.taboption("reboot", form.Flag, "isreboot", _('تفعيل اعادة التشغيل'));
		o.rmempty = true;
		o.default = false;

		o = s.taboption("reboot", form.Value, "reboot_h", _('اعادة التشغيل كل'));
		o.depends('isreboot', '1');
		for (let index = 1; index <= 100; index++) {
			o.value(index + 'h');
		}
		o.default = p;
		o.rmempty = true;

		return m.render();
	}
});
