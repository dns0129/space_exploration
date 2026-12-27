// Original, body-fixed albedo and height fields. Run generate-gargantua-textures.py.
// Each texel is a sample on the unit sphere. There are no tile coordinates,
// image inputs, painted-in directional shadows or in-game code dependencies.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

namespace {
using std::abs;
using std::max;
using std::min;
using u32 = std::uint32_t;
constexpr double pi = 3.14159265358979323846;

struct V {
    double x, y, z;
    V operator+(V b) const { return {x+b.x, y+b.y, z+b.z}; }
    V operator-(V b) const { return {x-b.x, y-b.y, z-b.z}; }
    V operator*(double s) const { return {x*s, y*s, z*s}; }
};
double dot(V a, V b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
V unit(V p) { return p * (1/std::sqrt(dot(p,p))); }
V cross(V a, V b) { return {a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x}; }
template<typename T> T mix(T a, T b, double t) { return a + (b-a)*t; }
double sat(double x) { return std::clamp(x, 0., 1.); }
double sq(double x) { return x*x; }
double ramp(double a, double b, double x) {
    const double t = sat((x-a)/(b-a));
    return t*t*(3.-2.*t);
}
double line(double d, double w) { return 1-ramp(0, w, abs(d)); }
struct Material { V albedo; double elevation; };

// Aperiodic gradient field in a tetrahedral lattice. The compact polynomial
// kernel also gives a continuous slope for streamlines and frost erosion.
u32 sampleId(int i, int j, int k, u32 seed) {
    u32 x = u32(i)*0xd4bc74cdU ^ u32(j)*0x9394b45bU ^ u32(k)*0x5a36f3c7U ^ seed*0xe58b1e19U;
    x = (x ^ (x>>16)) * 0xb544a1a5U;
    return x ^ (x>>14);
}
const std::array<V, 256> directions = [] {
    std::array<V, 256> v{};
    for (int i=0; i<256; i++) {
        double y = (i+.5)/128.-1, r = std::sqrt(1-y*y), t = i*2.399963229728653;
        v[i] = {r*std::cos(t), y, r*std::sin(t)};
    }
    return v;
}();
double noise(V p, u32 seed, V* slope = nullptr) {
    const double s = (p.x+p.y+p.z)/3.;
    int x = int(std::floor(p.x+s)), y = int(std::floor(p.y+s)), z = int(std::floor(p.z+s));
    const double t = (x+y+z)/6.;
    const V v = p - V{x-t, y-t, z-t};
    const int a = v.x>=v.y, b = v.y>=v.z, c = v.z>v.x;
    const int rx = a+1-c, ry = b+1-a, rz = c+1-b;
    V derivative{};
    auto kernel = [&](int i, int j, int k, double skew) {
        V d = v - V{i-skew, j-skew, k-skew};
        double r = .5-dot(d,d);
        if (r<=0) return 0.;
        V g = directions[sampleId(x+i, y+j, z+k, seed)&255];
        double q = dot(g,d), r4 = sq(r*r);
        if (slope) derivative = derivative + g*r4 - d*(8*r*r*r*q);
        return r4*q;
    };
    double value = kernel(0,0,0,0);
    value += kernel(rx==2, ry==2, rz==2, 1./6.);
    value += kernel(rx>=1, ry>=1, rz>=1, 2./6.);
    value += kernel(1,1,1,.5);
    if (slope) *slope = derivative*78.;
    return value*78.;
}
double fractal(V p, double scale, u32 seed, int octaves, double gain=.53) {
    double h=0, w=1;
    for (int i=0; i<octaves; i++, scale*=2.071, w*=gain)
        h += noise(p*scale, seed+i)*w;
    return h;
}
V warp(V p, double f, u32 seed, double amplitude) {
    const V q = p*f;
    return p + V{noise(q, seed), noise(q, seed+1), noise(q, seed+2)}*amplitude;
}
// Successive ridge systems tend to branch off the steeper old ranges.
// Incision damps the next octave at valley bottoms, leaving level plains.
double ranges(V p, double f, u32 seed, int octaves) {
    double total=0, sum=0, w=1, erosion=1;
    for (int i=0; i<octaves; i++, f*=2.09, w*=.57) {
        const double ridge = sq(max(0., 1.-abs(noise(p*f, seed+i))));
        total += ridge*w*erosion;
        sum += w;
        erosion = mix(.38, 1., ramp(0, .9, ridge));
    }
    return total/sum;
}
// Advect tracers along the curl of a scalar potential on the sphere. Small
// steps at successively larger frequencies draw nested eddies and filaments.
V currents(V p, u32 seed) {
    for (double f : {1.6, 4.2, 10.2, 28., 63.}) {
        for (int pass=0; pass<3; pass++) {
            V slope;
            noise(p*f, seed, &slope);
            p = unit(p + cross(slope,p)*(.039/f));
        }
        seed++;
    }
    return p;
}
V vortex(V p, V axis, double radius, double turn) {
    double ca=dot(p,axis);
    if (ca < 1.-radius*radius*.5) return p;
    double angle = turn * sq(1.-2.*(1.-ca)/(radius*radius));
    double c=std::cos(angle), s=std::sin(angle);
    return p*c + axis*(ca*(1-c)) + cross(axis,p)*s;
}
Material miller(V p) {
    // The sea bed controls turquoise sand banks. Fast surface streaks, tidal
    // fronts and breakers affect light only, never the player's collision.
    const V bed = warp(warp(p,2.5,104,.055), 14., 107,.012);
    const double sand = fractal(bed, 1.35, 114, 9, .64);
    const double shelf = ramp(.14,.57, sand);
    const double bank = ramp(.39,.68, sand);
    const double bedHeight = sat(.43 + .62*sand + .025*noise(p*83,132));
    V water = mix(V{16,42,71}, V{40,81,108}, .12+.79*bedHeight);
    water = mix(water, {44,122,139}, shelf*.87);
    water = mix(water, {102,177,167}, bank*.8);

    V q = vortex(p, unit({.01,.38,1.}),.39,5.6);
    q = vortex(q, unit({.67,-.31,.83}),.28,-4.2);
    q = vortex(q, unit({-.55,-.76,-.53}),.47,6.3);
    q = vortex(q, unit({.4,.25,-1.}),.46,-4.8);
    q = currents(q, 196);
    const double dye = fractal(q, 2.25, 231, 6)+.084*fractal(p, 14., 247, 6,.62);
    const double wake = fractal(q, 11., 251, 4);
    const double turbulence = fractal(p, 153., 291, 4, .63);
    const double cold = ramp(-.1, .54, dye);
    const double foamFront = line(dye-.26, .08) + .47*line(dye-.16, .031);
    const double pressure = ramp(-.05, .56, wake+.09*turbulence);
    const double squall = ramp(-.3,.29,fractal(p,1.5,292,5,.58)+.15*turbulence);
    const double foam = sat((foamFront*.67+.11*cold)*(.09+.91*pressure)*squall
                         + line(sand-.46,.058)*ramp(-.22,.29,wake+.35*turbulence)*.62);
    water = mix(water, {89,146,166}, (.45*cold + .19*pressure)*(.23+.77*squall));
    water = mix(water, {207,229,224}, foam);
    water = water * (1.+.102*turbulence+.074*wake);
    return {water, bedHeight};
}

// Distance between the nearest two pressure centres. Fractures spread
// where ice sheets meet, with smaller cracks in highly stressed regions.
double fault(V p, u32 seed) {
    int i=int(std::floor(p.x)), j=int(std::floor(p.y)), k=int(std::floor(p.z));
    double first=16., second=16.;
    auto test = [&](int x,int y,int z) {
        u32 h=sampleId(x,y,z,seed);
        const auto offset = [](u32 n) { return .15 + (n&1023)*(.70/1023.); };
        V delta=p - V{x+offset(h), y+offset(h>>10), z+offset(h>>20)};
        double d=dot(delta,delta);
        if (d<first) { second=first; first=d; }
        else second=min(second,d);
    };
    for (int z=k-1; z<=k+1; z++)
    for (int y=j-1; y<=j+1; y++)
    for (int x=i-1; x<=i+1; x++) test(x,y,z);
    // A jittered point from the next shell can matter near a corner.
    // Never let an incomplete second-nearest distance create a straight cut.
    if (second > 1.15*1.15) {
        for (int z=k-2; z<=k+2; z++)
        for (int y=j-2; y<=j+2; y++)
        for (int x=i-2; x<=i+2; x++)
            if (max({abs(x-i),abs(y-j),abs(z-k)})==2) test(x,y,z);
    }
    return std::sqrt(second)-std::sqrt(first);
}
Material mann(V p) {
    const V q = warp(warp(p, 2.8,321,.044), 13.,325,.008);
    const V r = warp(q, 59.,329,.0018);
    const double crust = fractal(r, 1.36, 340, 10,.6);
    const double sheet = ramp(-.31,.24, crust+.21*abs(p.y));
    const double peak = ranges(r, 7., 370, 8);
    const double rock = ramp(.025,.43, fractal(r, 2.55, 392, 6));
    const double rockface = rock * ramp(.24,.72,peak+.22*noise(r*51,417));
    const double granular = fractal(p, 165., 420, 4, .59);
    const double shear = fractal(r,4.,462, 7,.52);
    const V stress = warp(warp(warp(r, 3.1, 485,.051), 22.,488,.0054),164.,493,.0011);
    const double fissure = fault(stress*3.11,431);
    const double chasm = line(fissure,.026)*ramp(-.08,.38,shear+.23*rock+.22*granular);
    const double lip = line(fissure-.036,.041)*ramp(-.08,.42,shear+.16*rock);
    const double crack = line(fault(stress*18.,452),.078)
                         * ramp(.05,.76, 1.-.87*sheet+.19*granular+.36*shear);
    const double glacier = ramp(.23,.73, peak+.12*noise(r*9,481));
    const double bedrock = ramp(-.14,.18,shear)*rock;
    const double rift = line(fractal(r,1.46,553,9,.5),.1);
    const double oldIce = line(fractal(r,4.8,579,6,.47),.12)*ramp(-.2,.5,shear);
    double h = .078+.31*sheet+(.18+.4*rock)*peak+.10*glacier*bedrock;
    h += lip*.017-chasm*.13-crack*.02-.065*rift-.04*(1.-sheet);
    V ice = mix(V{48,87,117}, V{151,191,215}, ramp(-.61,.05,crust));
    ice = mix(ice, {218,231,239}, .71*sheet+.26*glacier);
    ice = mix(ice, {44,55,72}, sat(1.07*rockface+.43*bedrock)*(.96-.23*sheet));
    ice = mix(ice, {66,106,134}, .72*rift*(.3+.63*bedrock+.12*granular));
    ice = mix(ice, {133,192,215}, .81*oldIce);
    ice = mix(ice, {16,73,98}, .64*crack);
    ice = mix(ice, {216,238,249}, .42*lip);
    ice = mix(ice, {12,33,49}, chasm*.88);
    ice = ice*(.83+.30*peak+.067*granular+.073*noise(r*89,540));
    return {ice, sat(h)};
}

Material edmunds(V p) {
    const V q = warp(warp(p, 2.4, 621,.05), 9., 625,.015);
    const V r = warp(warp(q, 36., 632,.004), 123.,636,.0015);
    const double province = fractal(r, 1.1, 655, 8,.63);
    const double massif = ranges(r, 6.1, 670, 8);
    const double strata = fractal(r, 2.3, 681, 8,.55);
    const double erosion = fractal(p, 69., 706, 5,.59);
    const double grains = fractal(p, 413., 724, 3,.63);
    const double mesas = ramp(-.065,.046, province-.18+.12*strata);
    const double basin = ramp(-.10,-.47,province);
    const double oxidation = ramp(-.22,.39, strata+.14*erosion);
    // A trunk gorge fed by an offset, smaller drainage network. The walls
    // expose distinct bands of compacted sediment at every elevation step.
    const double valley = abs(fractal(r, 1.31, 746, 7,.42)+.09);
    const double ravine = abs(fractal(r, 7.7, 758, 6,.41));
    const double tributary = line(ravine,.091)*line(valley,.22);
    const double canyon = sat(line(valley,.042)+.78*tributary);
    const double high = ramp(-.15,.21, province);
    const double raw = .24+.26*province+.235*mesas+.27*massif+.045*strata;
    const double terrace = .5+.5*std::sin(115*raw+1.3*erosion);
    const double fold = fractal(r, .85, 772, 7,.7);
    const double axis = dot(p,unit({.34,1.,-.12}))+.12*fold;
    const double trench = line(axis,.067)*ramp(-.43,.74,p.z+.34*erosion);
    double h = raw-.21*canyon*high+.024*terrace*mesas-.19*trench;
    const double wind = fractal(q,3.6, 782, 6, .39);
    const double dunes = .5+.5*std::sin(349*(p.y+.41*p.z-.3*p.x)+24*wind+3*erosion);
    const double duneField = basin*(.25+.68*ramp(-.35,.25,wind));
    V soil = mix(V{188,131,93},V{127,71,51},oxidation);
    soil = mix(soil,{202,158,115},ramp(.37,.81,massif)*high);
    soil = mix(soil,{229,194,148},duneField);
    soil = mix(soil,{169,108,80},mesas*.39);
    const double lava = ramp(.43,.73, strata+.036*erosion-.26*province)
                        *ramp(-.33,.41,fractal(q,1.37,791,4));
    soil = mix(soil,{78,57,52},.8*lava);
    soil = mix(soil, {72,45,42}, ramp(.48,.84,massif)*mesas*.78);
    soil = mix(soil,{241,213,183},line(province-.18+.12*strata,.03)*.36);
    soil = mix(soil,{119,56,38},line(valley,.15)*high*.67);
    soil = mix(soil,{64,35,31},canyon*high*.81);
    soil = mix(soil,{99,48,32}, trench*.82);
    soil = mix(soil,{244,196,154},line(abs(axis)-.063,.016)*trench*.37);
    soil = mix(soil,{239,209,173},line(valley-.078,.024)*high*.34);
    soil = soil*(.905+.21*massif+.092*erosion+.048*grains
                 +.13*(terrace-.5)*mesas+.18*(dunes-.5)*duneField);
    return {soil,sat(h)};
}
} // namespace

int main(int argc, char** argv) {
    if (argc != 3) return 1;
    const std::string id = argv[1];
    const auto shader = id == "miller" ? miller
                      : id == "mann" ? mann
                      : id == "edmunds" ? edmunds : nullptr;
    const int width = std::stoi(argv[2]), height = width / 2;
    if (!shader || width < 2 || width > 8192 || width % 2) return 1;
    const auto pack = [](double c) { return std::uint8_t(std::clamp(c, 0., 255.) + .5); };
    std::vector<std::array<std::uint8_t, 4>> row(width);
    std::vector<V> meridian(width);
    // Match terrainMapNormal's body-fixed frame. UV starts in the south
    // but the JPEG and this output stream both start in the north.
    for (int i = 0; i < width; i++) {
        const double angle = (i + .5) * (2 * pi / width);
        meridian[i] = {-std::cos(angle), 0., std::sin(angle)};
    }
    for (int j = 0; j < height; j++) {
        if (width == 8192 && j % 512 == 0)
            std::fprintf(stderr, "%s: %d / %d rows\n", id.c_str(), j, height);
        const double lat = (.5 - (j + .5) / height) * pi;
        const double c = std::cos(lat), s = std::sin(lat);
        for (int i = 0; i < width; i++) {
            const V p = meridian[i] * c + V{0., s, 0.};
            const auto [rgb, level] = shader(p);
            row[i] = {pack(rgb.x), pack(rgb.y), pack(rgb.z), pack(255. * level)};
        }
        if (std::fwrite(row.data(), 4, width, stdout) != std::size_t(width)) return 2;
    }
    return std::fflush(stdout) != 0;
}
